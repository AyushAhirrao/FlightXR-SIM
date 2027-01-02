// F-22 cockpit: four main displays (8 in centre, three 6.25 in), two 3 x 4 in up-front displays around the control
// panel, side stick, throttles, landing-gear handle, seat and a collimated head-up display.
// Shapes and arrangement were checked against public-domain US Air Force photographs of the F-22A and YF-22 cockpits.
import * as THREE from 'three';
import { type Pane, pane } from '../xr/panes';
import { art, button, dial } from './deckart';
import { capsFor, keyCap } from './caps';
import { crisp, crispTexture } from './crisp';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Telemetry } from '../sim/flight';
import { F22, F22_CG } from '../sim/f22';
import type { PokeTarget } from './cabin';
import type { Ctx, PanelState } from './instruments';
import { drawMap } from './instruments';
import { consoleTop, placard, subPanel } from './jetart';
import { canopyHalf, deckY, skin } from './jetframe';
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
  const grey = M.plastic(0x4d5358, 0.62), // painted seat and floor structure
    tub = M.plastic(0x17181a, 0.82, 0.8),
    key = new THREE.MeshStandardMaterial({
      color: 0x2c3033,
      roughness: 0.55,
      emissive: 0xffffff,
      emissiveIntensity: 0.004,
    }),
    yellow = M.plastic(0xe0ab00, 0.42, 0.2),
    edge = M.plastic(0x3a4a60, 0.7),
    printed = (map: THREE.Texture) =>
      new THREE.MeshStandardMaterial({
        map,
        roughness: 0.62,
        normalMap: M.grain,
        normalScale: new THREE.Vector2(0.3, 0.3),
      });
  const plain = (
    w: number,
    h: number,
    d: number,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
    p: THREE.Object3D,
  ) => {
    const o = mesh(boxUV(new THREE.BoxGeometry(w, h, d), 9), m, p);
    o.position.set(x, y, z);
    return o;
  };
  /** Bat-handle switch standing on a surface whose normal is +y of `p`. */
  const toggle = (x: number, y: number, z: number, p: THREE.Object3D, guard = false) => {
    const nut = mesh(new THREE.CylinderGeometry(0.0042, 0.0046, 0.003, 6), M.steel, p);
    nut.position.set(x, y + 0.0015, z);
    if (guard) {
      box(0.011, 0.012, 0.024, 0.002, M.red, x, y + 0.007, z, p).rotation.x = 0.12;
      return;
    }
    const lever = mesh(new THREE.CylinderGeometry(0.0021, 0.0013, 0.015, 8), M.steel, p);
    lever.position.set(x, y + 0.009, z - 0.002);
    lever.rotation.x = -0.3;
  };
  const knob = (x: number, y: number, z: number, r: number, p: THREE.Object3D) => {
    const k = mesh(new THREE.CylinderGeometry(r * 0.86, r, 0.012, 18), M.black, p);
    k.position.set(x, y + 0.006, z);
    plain(0.0014, 0.0008, r * 0.8, M.white, x, y + 0.0124, z - r * 0.4, p);
  };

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
    // sill rail: a flat-topped black beam with bolts, as on the real canopy ledge
    const beam = line.map(({ x, y, z }) =>
      (
        [
          [0.012, 0.0],
          [0.006, 0.014],
          [-0.034, 0.016],
          [-0.044, 0.008],
          [-0.046, -0.042],
          [-0.012, -0.056],
        ] as const
      ).map(([dx, dy]) => new THREE.Vector3(x + s * dx, y + dy, z)),
    );
    if (s > 0) beam.forEach((r) => r.reverse());
    const rail = M.blackMatt.clone();
    rail.side = THREE.DoubleSide;
    mesh(boxUV(skin(beam, [1, 2, 3, 4]), 9), rail);
    for (let i = 9; i < N; i += 3) {
      const b = mesh(new THREE.CylinderGeometry(0.004, 0.0045, 0.003, 6), M.steel);
      b.position.copy(line[i]).add(new THREE.Vector3(s * -0.012, 0.0165, 0));
    }
    // avionics box low on the side wall
    box(0.035, 0.075, 0.17, 0.005, M.black, s * 0.452, -0.44, 0.2);
    for (const z of [0.13, 0.27])
      for (const y of [-0.415, -0.465]) {
        const b = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.003, 8).rotateZ(Math.PI / 2), M.steel);
        b.position.set(s * 0.434, y, z);
      }
    // consoles
    box(0.18, 0.34, 1.0, 0.008, tub, s * 0.368, -0.69, -0.12);
    const top = mesh(new THREE.PlaneGeometry(0.17, 0.98).rotateX(-Math.PI / 2), printed(consoleTop(s)));
    top.position.set(s * 0.365, -0.5195, -0.12);
    const deck = new THREE.Group(); // switches; y = 0 is the console surface, z runs aft from its front edge
    deck.position.set(s * 0.365, -0.5195, -0.61);
    pit.add(deck);
    for (const x of [-0.055, -0.03, -0.005]) for (const z of [0.075, 0.13]) toggle(x, 0, z, deck);
    for (const z of [0.225, 0.262, 0.299, 0.336]) toggle(s * 0.062, 0, z, deck, s < 0);
    for (const x of [-0.055, -0.02, 0.015]) toggle(x, 0, 0.705, deck, x > 0);
    for (const x of [-0.052, 0, 0.052]) knob(x, 0, 0.79, 0.0115, deck);
    for (const x of [-0.055, -0.0275, 0, 0.0275, 0.055]) plain(0.015, 0.004, 0.013, M.gloss, x, 0.002, 0.862, deck);
    knob(0.05, 0, 0.1, 0.013, deck);
    // sloping switch panel in front of the console, below the outer display
    const sub = new THREE.Group();
    sub.position.set(s * 0.388, -0.482, -0.592);
    sub.rotation.x = Math.PI / 2 - 0.85;
    pit.add(sub);
    box(0.122, 0.022, 0.112, 0.004, M.black, 0, -0.0115, 0, sub);
    mesh(new THREE.PlaneGeometry(0.116, 0.106).rotateX(-Math.PI / 2), printed(subPanel(s)), sub).position.y = 0.0004;
    for (let i = 0; i < 4; i++) toggle(-0.042 + i * 0.028, 0, -0.022, sub, s < 0 && i < 2);
    for (const x of [-0.036, 0, 0.036]) knob(x, 0, 0.026, 0.0095, sub);
    // housing between the outer display and the side wall: gear handle on the left, guide card on the right
    box(0.078, 0.17, 0.14, 0.006, M.black, s * 0.366, -0.355, -0.645);
  }
  box(0.94, 0.78, 0.03, 0.01, tub, 0, -0.76, -0.98);
  box(0.94, 0.7, 0.05, 0.004, tub, 0, -0.588, 0.6);
  {
    // rear deck, out to the edge of the canopy opening all the way back
    const rows: THREE.Vector3[][] = [];
    for (let z = 0.575; z < 1.66; z += 0.09) {
      const st = z + JET_EYE.z + F22_CG,
        w = canopyHalf(st) - 0.022,
        y = deckY(st, w) - JET_EYE.y;
      rows.push(
        [-1, -0.94, -0.5, 0, 0.5, 0.94, 1].map((k) => new THREE.Vector3(k * w, Math.abs(k) === 1 ? y : y - 0.012, z)),
      );
    }
    const m = M.blackMatt.clone();
    m.side = THREE.DoubleSide;
    mesh(boxUV(skin(rows), 9), m);
    box(0.34, 0.09, 0.3, 0.02, M.black, 0, -0.25, 0.86);
  }
  {
    const sign = mesh(new THREE.PlaneGeometry(0.075, 0.03), printed(placard()));
    sign.position.set(0.4745, -0.312, -0.22);
    sign.rotation.y = -Math.PI / 2;
  }

  // ---------- glareshield and panel ----------
  /** Depth at which the hood stops being the pilot's glareshield and becomes the deck under the windscreen. */
  const HOOD = { aft: -0.5, nose: -1.545 };
  {
    // hood: flat top, sloping shoulders and side cheeks that reach down past the sills around the displays
    const section = (z: number) => {
      const st = z + JET_EYE.z + F22_CG,
        half = Math.max(0.05, canopyHalf(st) - 0.028),
        k = THREE.MathUtils.clamp((z - HOOD.aft) / (HOOD.nose - HOOD.aft), 0, 1),
        sill = deckY(st, half) - JET_EYE.y,
        y = THREE.MathUtils.lerp(-0.165, -0.305, Math.pow(k, 1.15)),
        w = Math.min(0.465, half),
        low = THREE.MathUtils.lerp(-0.375, sill - 0.02, THREE.MathUtils.smoothstep(-z, 0.72, 0.8));
      // corner points of the right half, then rounded
      const c = [
        [0, y + 0.004],
        [w * 0.56, y],
        [w * 0.86, y - 0.045 * (1 - k * 0.6)],
        [w, THREE.MathUtils.lerp(-0.33, sill, Math.min(1, k * 2))],
        [Math.min(w, 0.462), low],
      ];
      const out: [number, number][] = [[c[0][0], c[0][1]]];
      for (let i = 1; i < 4; i++) {
        const [p, q, r] = [c[i - 1], c[i], c[i + 1]],
          cutAt = (a: number[], d: number) => {
            const l = Math.hypot(a[0] - q[0], a[1] - q[1]) || 1,
              t = Math.min(0.45, d / l);
            return [q[0] + (a[0] - q[0]) * t, q[1] + (a[1] - q[1]) * t];
          },
          a = cutAt(p, 0.022),
          b = cutAt(r, 0.022);
        for (let j = 0; j <= 4; j++) {
          const t = j / 4,
            u = 1 - t;
          out.push([u * u * a[0] + 2 * u * t * q[0] + t * t * b[0], u * u * a[1] + 2 * u * t * q[1] + t * t * b[1]]);
        }
      }
      out.push([c[4][0], c[4][1]]);
      return out;
    };
    /** The aft edge leans forward on its way down. */
    const rake = (y: number) => THREE.MathUtils.clamp((-0.2 - y) / 0.27, 0, 1) * 0.13;
    const rings = [-0.5, -0.54, -0.6, -0.68, -0.78, -0.9, -1.03, -1.16, -1.29, -1.42, HOOD.nose].map((z) => {
      const half = section(z),
        full = [...half.map(([x, y]) => [-x, y]).reverse(), ...half.slice(1)],
        fade = THREE.MathUtils.clamp((z + 0.72) / 0.22, 0, 1);
      return full.map(([x, y]) => new THREE.Vector3(x, y, z - rake(y) * fade));
    });
    const pad = M.blackMatt.clone();
    pad.side = THREE.DoubleSide;
    mesh(boxUV(skin(rings), 6), pad);
    // padded blue-grey edge
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rings[0], false, 'centripetal'), 90, 0.0062, 8), edge);
    // seams and fasteners along the top
    for (const s of [-1, 1]) {
      const seam = mesh(new THREE.BoxGeometry(0.0015, 0.0012, 0.5), M.gloss);
      seam.position.set(s * 0.205, -0.1945, -0.79);
      seam.rotation.x = -0.12;
      for (let i = 0; i < 6; i++) {
        const z = -0.54 - i * 0.09,
          sec = section(z),
          b = mesh(new THREE.CylinderGeometry(0.0038, 0.0042, 0.002, 10), M.steel);
        b.position.set(s * 0.23, sec[1][1] + 0.0008, z);
      }
    }
    // bulkhead behind the displays closes the space under the hood out to the side walls
    const half = section(-0.755),
      back = new THREE.Shape([
        new THREE.Vector2(-0.49, -1.12),
        new THREE.Vector2(-0.49, -0.36),
        ...half
          .map(([x, y]) => new THREE.Vector2(-x, y))
          .reverse()
          .slice(1),
        ...half.slice(1, -1).map(([x, y]) => new THREE.Vector2(x, y)),
        new THREE.Vector2(0.49, -0.36),
        new THREE.Vector2(0.49, -1.12),
      ]);
    mesh(new THREE.ShapeGeometry(back), pad).position.z = -0.755;
  }
  const panel = new THREE.Group();
  panel.position.set(0, -0.435, -0.635);
  panel.rotation.x = -0.24;
  pit.add(panel);
  box(0.655, 0.36, 0.02, 0.008, M.blackMatt, 0, 0.02, -0.024, panel);
  // pedestal carrying the lower display, closer to the pilot and tipped up
  const lower = new THREE.Group();
  lower.position.set(0, -0.226, 0.022);
  lower.rotation.x = -0.2;
  panel.add(lower);
  box(0.2, 0.42, 0.1, 0.01, tub, 0, -0.12, -0.062, lower);
  for (const s of [-1, 1])
    for (const y of [0.075, -0.075]) {
      const b = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.003, 8).rotateZ(Math.PI / 2), M.steel, lower);
      b.position.set(s * 0.1005, y, -0.05);
    }

  interface Screen {
    draw: (g: Ctx, t: Telemetry, s: PanelState) => void;
    g: Ctx;
    tex: THREE.CanvasTexture;
    every: number;
    acc: number;
  }
  const screens: Screen[] = [];
  const panes: Pane[] = [];
  const canvasTex = (W: number, H: number) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    crispTexture(tex);
    return { g: c.getContext('2d'), tex };
  };
  const text = (g: Ctx, s: string, x: number, y: number, px: number, col = WHITE, al: CanvasTextAlign = 'left') => {
    g.font = `700 ${px < 26 ? Math.round(px * 0.8 + 6) : px}px "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = al;
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.fillText(s, x, y);
  };
  /** Display unit: black case, pale inner line, white keys on all four sides and two knobs on the upper corners. */
  const display = (
    x: number,
    y: number,
    size: number,
    px: number,
    hz: number,
    draw: Screen['draw'],
    h = size,
    keys = 5,
    p: THREE.Object3D = panel,
  ) => {
    const b = 0.0195;
    box(size + b * 2, h + b * 2, 0.036, 0.004, M.black, x, y, -0.006, p);
    const { g, tex } = canvasTex(px, Math.round((px * h) / size));
    const m = mesh(
      new THREE.PlaneGeometry(size, h),
      crisp(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }), 'screen'),
      p,
    );
    m.position.set(x, y, 0.0126);
    pane(panes, m, tex);
    for (const s of [-1, 1]) {
      plain(0.0012, h + 0.004, 0.0012, M.steel, x + s * (size / 2 + 0.0014), y, 0.0126, p);
      plain(size + 0.004, 0.0012, 0.0012, M.steel, x, y + s * (h / 2 + 0.0014), 0.0126, p);
    }
    for (let i = 0; i < keys; i++)
      for (const s of [-1, 1]) {
        const o = (i + 0.5) / keys - 0.5;
        // dark keys with a thin white index line, flush in the bezel
        for (const [kx, ky, w, e] of [
          [x + s * (size / 2 + b * 0.56), y + o * h * 0.8 - 0.006, 0.0086, 0.0094],
          [x + o * size * 0.8, y + s * (h / 2 + b * 0.56), 0.0094, 0.0086],
        ]) {
          mesh(keyCap(w, e, 0.0028), key, p).position.set(kx, ky, 0.012);
          plain(0.0046, 0.0008, 0.0002, M.white, kx, ky, 0.0149, p);
        }
      }
    if (keys)
      for (const s of [-1, 1]) {
        const k = cyl(0.0062, 0.0068, 0.013, key, p, 16);
        k.rotation.x = Math.PI / 2;
        k.position.set(x + s * (size / 2 + b * 0.5), y + h / 2 + b * 0.5, 0.018);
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
  // the knobs on the upper corners of the map display
  for (const [id, label, s] of [
    ['turn:screens', 'SCREEN BRIGHTNESS', -1],
    ['turn:range', 'MAP RANGE', 1],
  ] as const)
    targets.push({
      id,
      label,
      pos: map.position
        .clone()
        .add(new THREE.Vector3(s * 0.1113, 0.1113, 0.012))
        .applyMatrix4(panel.matrix)
        .add(JET_EYE),
      n: new THREE.Vector3(0, 0, 1).transformDirection(panel.matrix),
      r: 0.013,
      hot: 0,
      turn: true,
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
  display(
    0,
    0,
    0.159,
    384,
    12,
    (g, t) => {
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
    },
    0.159,
    5,
    lower,
  );
  // up-front displays and keypad
  const upper = (x: number, draw: Screen['draw']) => display(x, 0.166, 0.1, 288, 5, draw, 0.072, 0);
  upper(-0.218, (g, t) => {
    clear(g, 288, 207);
    text(g, 'KT', 14, 34, 22, DIM);
    text(g, t.ias.toFixed(0), 274, 34, 46, GREEN, 'right');
    text(g, 'FT', 14, 90, 22, DIM);
    text(g, t.altFt.toFixed(0), 274, 90, 46, GREEN, 'right');
    text(g, 'FPM', 14, 146, 22, DIM);
    text(g, String(Math.round(t.vsFpm / 100) * 100 || 0), 274, 146, 40, GREEN, 'right');
  });
  upper(0.218, (g, t, s) => {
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
  // integrated control panel under the head-up display: white keys and five data windows
  {
    const icp = new THREE.Group();
    icp.position.set(0, -0.2275, -0.545);
    icp.rotation.x = -0.32;
    pit.add(icp);
    box(0.17, 0.086, 0.07, 0.005, M.black, 0, 0, -0.035, icp);
    // the key field, painted with its legends; the keys themselves are raised from the painting
    const keys = printed(
      art(170, 86, 6, (g) => {
        g.fillStyle = '#17191b';
        g.fillRect(0, 0, 170, 86);
        ['AP', 'COM', 'GEAR', 'NAV', 'LDG', 'STPT', 'PARK', 'HUD', 'START'].forEach((t, i) =>
          button(g, 85 + (i - 4) * 17.2, 9.5, 14.2, 10.6, t, '#e6ebe8'),
        );
        ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'ENT'].forEach((t, i) =>
          button(g, 17 + (i % 3) * 14.5, 30.5 + Math.floor(i / 3) * 14.5, 11.8, 11.8, t, '#e6ebe8'),
        );
        for (let i = 0; i < 5; i++) dial(g, 66.5, 29.5 + i * 11.7, 4.4, 0.4 * i, '#4b5053');
        for (const [y, t] of [
          [39, '▲'],
          [63, '▼'],
        ] as const)
          button(g, 158.5, y, 10.4, 11.8, t, '#e6ebe8');
      }),
    );
    mesh(new THREE.PlaneGeometry(0.17, 0.086), keys, icp).position.z = 0.0003;
    mesh(capsFor(keys.map), keys, icp).position.z = 0.0003;
    icp.updateMatrix();
    (
      [
        ['auto', 'AUTOPILOT', 0],
        ['gear', 'LANDING GEAR', 2],
        ['lights', 'LANDING LIGHT', 4],
        ['park', 'PARKING BRAKE', 6],
        ['start', 'START ENGINES', 8],
      ] as const
    ).forEach(([id, label, i]) =>
      targets.push({
        id,
        label,
        pos: new THREE.Vector3((i - 4) * 0.0172, 0.0335, 0.005).applyMatrix4(icp.matrix).add(JET_EYE),
        n: new THREE.Vector3(0, 0, 1).transformDirection(icp.matrix),
        r: 0.013,
        hot: 0,
      }),
    );
    const { g, tex } = canvasTex(300, 224);
    const m = mesh(
      new THREE.PlaneGeometry(0.075, 0.056),
      crisp(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }), 'screen'),
      icp,
    );
    m.position.set(0.0275, -0.0098, 0.0009);
    pane(panes, m, tex);
    screens.push({
      g,
      tex,
      every: 0.5,
      acc: 3,
      draw(g, t, s) {
        g.fillStyle = '#0b0c0d';
        g.fillRect(0, 0, 300, 224);
        const rows = [
          ['COM1', '118.700'],
          ['ILS', t.ilsValid ? `${t.dme.toFixed(1)} NM` : 'NO SIGNAL'],
          ['HDG', `${String(Math.round(t.hdg) % 360 || 360).padStart(3, '0')}`],
          ['FUEL', `${Math.round(t.fuel)} KG`],
          ['MODE', s.flight.onGround ? 'GROUND' : t.gear > 0.5 ? 'LANDING' : 'CRUISE'],
        ];
        rows.forEach(([a, b], i) => {
          g.fillStyle = '#06230f';
          g.fillRect(4, i * 45 + 3, 292, 37);
          text(g, a, 14, i * 45 + 23, 25, '#39c26c');
          text(g, b, 286, i * 45 + 23, 27, GREEN, 'right');
        });
      },
    });
    // fire warning lights under red covers either side
    for (const s of [-1, 1]) {
      box(0.044, 0.024, 0.03, 0.003, grey, s * 0.111, -0.1955, -0.548);
      for (const x of [-1, 1]) box(0.0165, 0.0165, 0.008, 0.002, M.red, s * 0.111 + x * 0.0095, -0.1955, -0.532);
    }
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
    // two curved slot covers and two big moulded grips, the outer one taller
    for (const s of [-1, 1])
      plain(
        0.007,
        0.0015,
        len + 0.02,
        M.steel,
        x + s * 0.017,
        JET.throttle.y - 0.069,
        (JET.throttle.zIdle + JET.throttle.zFull) / 2,
        sides,
      );
    const side = new THREE.Shape();
    side.moveTo(-0.03, -0.022);
    side.quadraticCurveTo(-0.04, 0.004, -0.024, 0.021);
    side.quadraticCurveTo(-0.002, 0.034, 0.024, 0.02);
    side.quadraticCurveTo(0.04, 0.008, 0.034, -0.012);
    side.quadraticCurveTo(0.02, -0.026, -0.03, -0.022);
    const shell = new THREE.ExtrudeGeometry(side, {
      depth: 0.02,
      bevelEnabled: true,
      bevelSize: 0.005,
      bevelThickness: 0.0055,
      bevelSegments: 4,
      curveSegments: 10,
    });
    shell.translate(0, 0, -0.01).rotateY(-Math.PI / 2);
    const moulded = M.plastic(0x6f7371, 0.55);
    for (const s of [-1, 1]) {
      box(0.006, 0.06, 0.022, 0.002, M.steel, s * 0.017, -0.045, 0, throttle);
      const grip = mesh(boxUV(shell.clone(), 9), moulded, throttle);
      grip.position.set(s * 0.0172, s < 0 ? 0.004 : 0, 0);
    }
    for (const [y, z, m] of [
      [0.012, -0.018, M.gloss],
      [-0.002, -0.022, M.red],
      [0.006, 0.002, M.gloss],
      [-0.01, -0.008, M.steel],
    ] as const) {
      const b = mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.005, 12).rotateZ(Math.PI / 2), m, throttle);
      b.position.set(0.0345, y, z);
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
  box(0.016, 0.085, 0.006, 0.002, M.gloss, JET.gear.x, (JET.gear.yUp + JET.gear.yDown) / 2, JET.gear.z - 0.0075);
  box(0.006, 0.006, 0.034, 0.002, M.steel, 0, 0, 0.016, gear);
  const wheel = mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 0.012, 24).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xe8ecec, roughness: 0.4, emissive: 0x000000 }),
    gear,
  );
  wheel.position.z = 0.036;
  const lamp = new THREE.MeshBasicMaterial({ color: 0x103018, toneMapped: false });
  for (const [dx, dy] of [
    [0, 0.012],
    [-0.01, -0.004],
    [0.01, -0.004],
  ]) {
    const l = mesh(new THREE.CircleGeometry(0.0035, 14), lamp);
    l.position.set(JET.gear.x - 0.034 + dx * 0.8, -0.3 + dy, JET.gear.z - 0.0035);
  }
  box(0.029, 0.034, 0.006, 0.002, M.gloss, JET.gear.x - 0.034, -0.3, JET.gear.z - 0.0075);

  // ---------- ejection seat ----------
  const cloth = M.fabric.clone();
  cloth.color.setHex(0x55564c);
  // cushion in stitched sections on a painted metal pan
  for (const s of [-1, 1]) box(0.165, 0.085, 0.24, 0.034, cloth, s * 0.084, -0.838, 0.1);
  for (const s of [-1, 1]) box(0.165, 0.08, 0.2, 0.034, cloth, s * 0.084, -0.832, -0.1).rotation.x = 0.08;
  box(0.4, 0.17, 0.46, 0.012, grey, 0, -0.965, 0.02);
  for (const s of [-1, 1]) {
    box(0.022, 0.15, 0.44, 0.008, grey, s * 0.196, -0.86, 0.02);
    // ejection handles: striped yellow loops at both sides of the seat
    const loop = new THREE.Shape(),
      hole = new THREE.Path();
    loop.absellipse(0, 0, 0.03, 0.058, 0, Math.PI * 2, false);
    hole.absellipse(0, 0.002, 0.0165, 0.041, 0, Math.PI * 2, true);
    loop.holes.push(hole);
    const h = new THREE.Group();
    h.position.set(s * 0.2, -0.75, -0.15);
    h.rotation.set(0.35, Math.PI / 2, 0, 'YXZ');
    pit.add(h);
    mesh(
      boxUV(
        new THREE.ExtrudeGeometry(loop, {
          depth: 0.012,
          bevelEnabled: true,
          bevelSize: 0.003,
          bevelThickness: 0.003,
          bevelSegments: 2,
          curveSegments: 20,
        }),
        9,
      ),
      yellow,
      h,
    ).position.z = -0.006;
    for (const y of [-0.026, -0.012, 0.002, 0.016])
      plain(0.0145, 0.005, 0.0192, M.black, s * 0.0238, y, 0, h).rotation.z = 0.5;
  }
  {
    const back = new THREE.Group();
    back.position.set(0, -0.82, 0.24);
    back.rotation.x = 0.26;
    pit.add(back);
    for (const [y, h] of [
      [0.12, 0.2],
      [0.33, 0.2],
      [0.55, 0.22],
    ])
      for (const s of [-1, 1]) box(0.185, h, 0.09, 0.034, cloth, s * 0.095, y, 0, back);
    box(0.3, 0.2, 0.1, 0.04, M.blackMatt, 0, 0.82, -0.01, back);
    for (const s of [-1, 1]) {
      box(0.042, 0.62, 0.008, 0.003, M.seatDark, s * 0.095, 0.35, -0.046, back);
      box(0.03, 0.95, 0.1, 0.008, M.black, s * 0.22, 0.42, 0.05, back);
    }
  }
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.015), M.steel);
    c.position.set(s * 0.15, -0.95, -0.85);
    c.rotation.x = -0.4;
    pit.add(c);
  }
  // ---------- head-up display ----------
  {
    // projector window sunk into the hood
    box(0.2, 0.012, 0.2, 0.004, M.black, 0, -0.1795, -0.66).rotation.x = -0.1;
    const lens = new THREE.MeshStandardMaterial({ color: 0x04100a, roughness: 0.3, envMapIntensity: 0.25 });
    box(0.165, 0.004, 0.16, 0.0015, lens, 0, -0.1725, -0.655).rotation.x = -0.1;
    // frame: a rounded arch around the combiner, held by two swept side plates
    const W = 0.112,
      H0 = -0.17,
      H1 = 0.075;
    const arch = (e: number) => {
      const p = new THREE.Path();
      p.moveTo(-W - e, H0);
      p.lineTo(-W - e, H1 - 0.03);
      p.quadraticCurveTo(-W - e, H1 + e, -W + 0.03, H1 + e);
      p.lineTo(W - 0.03, H1 + e);
      p.quadraticCurveTo(W + e, H1 + e, W + e, H1 - 0.03);
      p.lineTo(W + e, H0);
      return p.getPoints(10);
    };
    const ring = new THREE.Shape([...arch(0.0065), ...arch(-0.0005).reverse()]);
    mesh(boxUV(new THREE.ExtrudeGeometry(ring, { depth: 0.014, bevelEnabled: false }), 9), M.blackMatt).position.z =
      -0.541;
    const fin = new THREE.Shape(); // side view: x = forward, y = up
    fin.moveTo(0, -0.18);
    fin.lineTo(0, -0.01);
    fin.quadraticCurveTo(0.018, 0.0, 0.026, -0.02);
    fin.quadraticCurveTo(0.045, -0.1, 0.12, -0.15);
    fin.lineTo(0.155, -0.2);
    const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.005, bevelEnabled: false }).rotateY(Math.PI / 2);
    for (const s of [-1, 1]) mesh(boxUV(fg.clone(), 9), M.blackMatt).position.set(s * 0.1155 - 0.0025, 0, -0.53);
  }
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
    panes: () => panes,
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
      void main() { vQ = position.xy; // direction from the eye, worked out near the eye: far from the origin world positions are too coarse
        vP = transpose(mat3(viewMatrix)) * (modelViewMatrix * vec4(position, 1.0)).xyz; vE = vec3(0.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <own_depth>
      }`,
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
      if (t.agl < 1500) put(`R ${Math.max(0, Math.round(t.agl * 3.281))}`, 11.6, -10.5, 25, 'right');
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
