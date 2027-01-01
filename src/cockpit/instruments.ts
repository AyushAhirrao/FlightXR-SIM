// Panel instruments. Dial faces are static textures; needles, cards and balls are real geometry, so the panel reads as
// depth in VR and costs no canvas redraws. Only the glass displays are redrawn, a few times a second.
import * as THREE from 'three';
import { keyCap } from './caps';
import { onlyLight, type Pane, pane } from '../xr/panes';
import { crisp, crispTexture, glow } from './crisp';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Alerts } from '../sim/alerts';
import type { Flight, Telemetry } from '../sim/flight';
import { RWY } from '../sim/flight';
import { mood } from '../world/mood';
import { airportsIn, frame, fromRunway, type Runway } from '../sim/places';
import type { PokeTarget } from './cabin';
import { PANEL_Z, px, PX, py } from './layout';
import type { CabinMaterials } from './materials';

const D2R = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export type Ctx = CanvasRenderingContext2D;

export interface PanelState {
  time: number;
  park: boolean;
  lights: boolean;
  view: string;
  radarRange: number;
  flight: Flight;
  heightAt: (x: number, z: number) => number;
  alerts: Alerts;
}

// ---------- drawing helpers (512 px dial, centre 256) ----------
function dial(draw: (g: Ctx) => void, bg = '#0c0c0d') {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, 512, 512);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const INK = '#edece4';
const at = (r: number, deg: number): [number, number] => [256 + r * Math.sin(deg * D2R), 256 - r * Math.cos(deg * D2R)];
function tick(g: Ctx, deg: number, r0: number, r1: number, w: number, col = INK) {
  g.strokeStyle = col;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(...at(r0, deg));
  g.lineTo(...at(r1, deg));
  g.stroke();
}
function text(g: Ctx, s: string, x: number, y: number, size: number, col = INK, w = 600) {
  g.fillStyle = col;
  g.font = `${w} ${size}px "Helvetica Neue", Arial, sans-serif`;
  g.fillText(s, x, y);
}
const label = (g: Ctx, s: string, deg: number, r: number, size: number, col = INK) =>
  text(g, s, ...at(r, deg), size, col);
function arc(g: Ctx, a: number, b: number, r: number, w: number, col: string) {
  g.strokeStyle = col;
  g.lineWidth = w;
  g.beginPath();
  g.arc(256, 256, r, (a - 90) * D2R, (b - 90) * D2R);
  g.stroke();
}

const R0 = 39 * PX; // 3-1/8 in instrument

export function buildInstruments(root: THREE.Group, M: CabinMaterials, targets: PokeTarget[]) {
  const updaters: ((t: Telemetry, s: PanelState, dt: number) => void)[] = [];
  const needleMat = new THREE.MeshStandardMaterial({
    color: 0xf2f0e8,
    roughness: 0.6,
    emissive: 0x2a2926,
    envMapIntensity: 0.8,
  });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.6, envMapIntensity: 0.8 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xe8601a, roughness: 0.6, emissive: 0x301000 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf0b814, roughness: 0.6, emissive: 0x2a2000 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    roughness: 0.05,
    ...onlyLight,
    envMapIntensity: 0.5,
  });
  const lit: THREE.MeshStandardMaterial[] = [needleMat, orange];
  const faceMat = (map: THREE.Texture, alpha = false) => {
    const m = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.85,
      envMapIntensity: 0.8,
      emissiveMap: map,
      emissive: 0x181715,
      transparent: alpha,
      alphaTest: alpha ? 0.4 : 0,
    });
    lit.push(m);
    return crisp(m, 'print');
  };

  const panes: Pane[] = [],
    dials: Pane[] = [],
    small: Pane[] = [],
    /** how bright the dial faces look, for the headset's own layers */
    level = { value: 0.8 };
  const bezelGeo = new THREE.LatheGeometry(
    [
      [0.985, 0],
      [1.13, 0],
      [1.13, 0.05],
      [1.1, 0.13],
      [1.04, 0.16],
      [0.98, 0.15],
      [0.94, 0.08],
      [0.94, 0],
    ].map(([r, z]) => new THREE.Vector2(r, z)),
    56,
  ).rotateX(Math.PI / 2);
  const disc = new THREE.CircleGeometry(1, 56);

  interface G {
    g: THREE.Group;
    r: number;
  }
  /** Mounting ring, face and cover glass at photo coordinates. */
  function gauge(x: number, y: number, r: number, face: THREE.Texture | null, knob?: [number, string]): G {
    const g = new THREE.Group();
    g.position.set(px(x), py(y), PANEL_Z);
    root.add(g);
    const b = new THREE.Mesh(bezelGeo, M.black);
    b.scale.setScalar(r);
    g.add(b);
    if (face) {
      const f = new THREE.Mesh(disc, faceMat(face));
      f.scale.setScalar(r * 0.97);
      f.position.z = 0.0008;
      f.receiveShadow = true;
      g.add(f);
      pane(r === R0 ? dials : small, f, face, { size: [r * 1.94, r * 1.94], level });
    }
    const gl = new THREE.Mesh(disc, glassMat);
    gl.scale.setScalar(r * 0.95);
    gl.position.z = r * 0.12;
    gl.renderOrder = 4;
    g.add(gl);
    if (r > 0.03)
      for (let i = 0; i < 4; i++) {
        const a = (i + 0.5) * (Math.PI / 2),
          s = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.002, 10).rotateX(Math.PI / 2), M.steel);
        s.position.set(Math.cos(a) * r * 1.24, Math.sin(a) * r * 1.24, 0.001);
        g.add(s);
      }
    if (knob) {
      const a = knob[0] * D2R,
        k = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.007, 0.014, 16).rotateX(Math.PI / 2), M.black);
      k.position.set(Math.sin(a) * r * 1.2, Math.cos(a) * r * 1.2, 0.008);
      g.add(k);
    }
    return { g, r };
  }
  /** Tapered pointer pivoting at the dial centre; angles in degrees clockwise from 12 o'clock. */
  function needle(p: G, len: number, w: number, z: number, mat: THREE.Material = needleMat, tail = 0.22, tip = 0.25) {
    const s = new THREE.Shape(),
      L = len * p.r,
      W = (w * p.r) / 2;
    s.moveTo(-W, -tail * p.r);
    s.lineTo(W, -tail * p.r);
    s.lineTo(W, L * (1 - tip));
    s.lineTo(W * 0.18, L);
    s.lineTo(-W * 0.18, L);
    s.lineTo(-W, L * (1 - tip));
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.0006, bevelEnabled: false }), mat),
      o = new THREE.Group();
    m.castShadow = true;
    o.userData.dyn = true;
    o.position.z = z;
    o.add(m);
    p.g.add(o);
    return (deg: number) => (o.rotation.z = -deg * D2R);
  }
  function hub(p: G, r = 0.1, z = 0.0045) {
    const h = new THREE.Mesh(new THREE.CylinderGeometry(r * p.r, r * p.r, 0.0012, 20).rotateX(Math.PI / 2), blackMat);
    h.position.z = z;
    p.g.add(h);
  }

  // ---------- airspeed ----------
  {
    // non-linear scale like the real dial
    const pts: [number, number][] = [
      [0, 0],
      [40, 32],
      [60, 72],
      [80, 118],
      [100, 162],
      [120, 202],
      [140, 240],
      [160, 274],
      [180, 305],
      [200, 332],
    ];
    const a = (v: number) => {
      v = clamp(v, 0, 200);
      let i = 1;
      while (pts[i][0] < v) i++;
      return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (v - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]);
    };
    const p = gauge(
      183,
      233,
      R0,
      dial((g) => {
        arc(g, a(48), a(129), 226, 16, '#1f9a3c');
        arc(g, a(129), a(163), 226, 16, '#e3b91b');
        arc(g, a(40), a(85), 210, 12, '#f4f4ee');
        tick(g, a(163), 196, 238, 8, '#e3221a');
        for (let v = 40; v <= 200; v += 5) tick(g, a(v), v % 10 ? 214 : 200, 232, v % 10 ? 3 : 5);
        for (let v = 40; v <= 200; v += 20) label(g, `${v}`, a(v), 160, 47);
        text(g, 'AIRSPEED', 256, 200, 25);
        text(g, 'KNOTS', 256, 332, 24);
      }),
    );
    const n = needle(p, 0.86, 0.085, 0.003);
    hub(p);
    updaters.push((t) => n(a(t.ias)));
  }
  // ---------- attitude indicator ----------
  {
    const p = gauge(283, 235, R0, null, [180, '']);
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 1024; // 1024 px = 100 degrees of pitch
    const g = c.getContext('2d'),
      ppd = 10.24;
    let gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, '#1d4f8f');
    gr.addColorStop(1, '#4d94d4');
    g.fillStyle = gr;
    g.fillRect(0, 0, 512, 512);
    gr = g.createLinearGradient(0, 512, 0, 1024);
    gr.addColorStop(0, '#7a4a22');
    gr.addColorStop(1, '#3b2110');
    g.fillStyle = gr;
    g.fillRect(0, 512, 512, 512);
    g.fillStyle = '#fff';
    g.fillRect(0, 509, 512, 6);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let d = -30; d <= 30; d += 5) {
      if (!d) continue;
      const y = 512 - d * ppd,
        w = d % 10 ? 34 : 66;
      g.fillRect(256 - w, y - 2, w * 2, 4);
      if (d % 10 === 0) for (const s of [-1, 1]) text(g, `${Math.abs(d)}`, 256 + s * 92, y, 27);
    }
    g.strokeStyle = 'rgba(255,255,255,.6)';
    g.lineWidth = 3;
    for (const k of [-300, -150, 150, 300]) {
      g.beginPath();
      g.moveTo(256, 512);
      g.lineTo(256 + k * 1.4, 800);
      g.stroke();
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.matrixAutoUpdate = false;
    const f = new THREE.Mesh(disc, faceMat(map));
    f.scale.setScalar(R0 * 0.97);
    f.position.z = 0.0008;
    f.userData.dyn = true;
    p.g.add(f);
    const ring = new THREE.Mesh(
      disc,
      faceMat(
        dial((g) => {
          g.clearRect(0, 0, 512, 512);
          g.fillStyle = '#4386c6';
          g.beginPath();
          g.arc(256, 256, 256, Math.PI, 0);
          g.arc(256, 256, 196, 0, Math.PI, true);
          g.fill();
          g.fillStyle = '#5b3518';
          g.beginPath();
          g.arc(256, 256, 256, 0, Math.PI);
          g.arc(256, 256, 196, Math.PI, 0, true);
          g.fill();
          for (const d of [-90, -60, -30, -20, -10, 0, 10, 20, 30, 60, 90])
            tick(g, d, 200, d % 30 ? 224 : 244, d % 30 ? 5 : 8);
        }, ''),
        true,
      ),
    );
    ring.scale.setScalar(R0 * 0.97);
    ring.userData.dyn = true;
    ring.position.z = 0.0016;
    p.g.add(ring);
    const fixed = (w: number, h: number, x: number, y: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.0012), orange);
      b.position.set(x, y, 0.0032);
      p.g.add(b);
    };
    fixed(0.013, 0.0015, -0.0135, 0);
    fixed(0.013, 0.0015, 0.0135, 0);
    fixed(0.0015, 0.0035, -0.0075, -0.0015);
    fixed(0.0015, 0.0035, 0.0075, -0.0015);
    fixed(0.0022, 0.0022, 0, 0);
    const tri = new THREE.Mesh(new THREE.CircleGeometry(0.0036, 3, Math.PI / 2), orange);
    tri.position.set(0, R0 * 0.72, 0.0032);
    p.g.add(tri);
    // gyro errors are not modelled; the card follows the aircraft attitude directly
    updaters.push((t) => {
      const b = t.bank * D2R,
        v = 0.5 + clamp(t.pitch, -32, 32) / 100,
        c0 = Math.cos(b),
        s0 = Math.sin(b);
      // uv' = R * (uv - .5) scaled (x full width, y half of the tall texture) + (0.5, v)
      const kx = 0.96,
        ky = 0.48;
      map.matrix.set(
        kx * c0,
        -kx * s0,
        0.5 - 0.5 * kx * (c0 - s0),
        ky * s0,
        ky * c0,
        v - 0.5 * ky * (s0 + c0),
        0,
        0,
        1,
      );
      ring.rotation.z = b;
    });
  }
  // ---------- altimeter ----------
  {
    const p = gauge(
      377,
      234,
      R0,
      dial((g) => {
        for (let i = 0; i < 50; i++) tick(g, i * 7.2, i % 5 ? 212 : 194, 234, i % 5 ? 3 : 7);
        for (let i = 0; i < 10; i++) label(g, `${i}`, i * 36, 160, 58);
        text(g, 'ALT', 198, 216, 22);
        text(g, '100 FEET', 256, 172, 17);
        g.fillStyle = '#000';
        g.fillRect(338, 236, 82, 40);
        g.strokeStyle = '#777';
        g.lineWidth = 2;
        g.strokeRect(338, 236, 82, 40);
        text(g, '29.92', 379, 257, 28);
      }),
      [225, ''],
    );
    const a = needle(p, 0.42, 0.05, 0.0018, needleMat, 0.1, 0.15),
      b = needle(p, 0.55, 0.15, 0.0028, needleMat, 0.12, 0.45),
      c = needle(p, 0.86, 0.075, 0.0038);
    hub(p, 0.09, 0.005);
    updaters.push((t) => {
      a((t.altFt / 100000) * 360);
      b(((t.altFt % 10000) / 10000) * 360);
      c(((t.altFt % 1000) / 1000) * 360);
    });
  }
  // ---------- turn coordinator ----------
  {
    const p = gauge(
      194,
      331,
      R0,
      dial((g) => {
        text(g, 'TURN COORDINATOR', 256, 148, 23);
        text(g, 'L', 82, 330, 30);
        text(g, 'R', 430, 330, 30);
        text(g, '2 MIN', 256, 424, 24);
        text(g, 'NO PITCH INFORMATION', 256, 456, 15);
        for (const s of [-1, 1]) {
          tick(g, s * 90, 200, 236, 9);
          tick(g, s * 110, 200, 236, 9);
        }
        g.fillStyle = '#b9b59c';
        g.beginPath();
        g.moveTo(140, 336);
        g.quadraticCurveTo(256, 390, 372, 336);
        g.lineTo(372, 372);
        g.quadraticCurveTo(256, 426, 140, 372);
        g.fill();
        g.fillStyle = '#111';
        g.fillRect(226, 352, 5, 46);
        g.fillRect(281, 352, 5, 46);
      }),
    );
    const plane = new THREE.Group();
    const bar = (w: number, h: number, x: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w * R0, h * R0, 0.0008), needleMat);
      m.position.set(x * R0, y * R0, 0);
      plane.add(m);
    };
    bar(1.5, 0.055, 0, 0);
    bar(0.13, 0.13, 0, 0);
    bar(0.03, 0.22, 0, 0.12);
    bar(0.32, 0.035, 0, 0.09);
    plane.userData.dyn = true;
    plane.position.z = 0.003;
    p.g.add(plane);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0033, 16, 12), M.black);
    ball.userData.dyn = true;
    p.g.add(ball);
    let x = 0,
      tilt = 0;
    updaters.push((t, _s, dt) => {
      const k = Math.min(1, dt * 5);
      tilt += (clamp((t.turnRate / 3) * 20, -45, 45) - tilt) * k;
      x += (clamp(-t.slip * 5, -1, 1) - x) * k;
      plane.rotation.z = -tilt * D2R;
      ball.position.set(x * 0.0165, -R0 * (0.52 - 0.12 * x * x), 0.0022);
    });
  }
  // ---------- compass cards (heading indicator and CDIs) ----------
  const cardTex = dial((g) => {
    for (let d = 0; d < 360; d += 5) tick(g, d, d % 10 ? 218 : 204, 236, d % 10 ? 3 : 5);
    for (let d = 0; d < 360; d += 30) {
      g.save();
      g.translate(256, 256);
      g.rotate(d * D2R);
      text(g, d % 90 ? `${d / 10}` : 'NESW'[d / 90], 0, -168, 50);
      g.restore();
    }
  });
  const card = (p: G, k = 0.97, z = 0.0009) => {
    const m = new THREE.Mesh(disc, faceMat(cardTex));
    pane(dials, m, cardTex, { size: [p.r * k * 2, p.r * k * 2], level });
    m.scale.setScalar(p.r * k);
    m.position.z = z;
    m.userData.dyn = true;
    p.g.add(m);
    return (h: number) => (m.rotation.z = h * D2R);
  };
  const airplane = (p: G, z: number, s: number, mat: THREE.Material) => {
    const g = new THREE.Group();
    for (const [w, h, y] of [
      [0.09, 0.95, 0],
      [0.8, 0.11, 0.08],
      [0.34, 0.08, -0.38],
    ]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w * s * p.r, h * s * p.r, 0.0006), mat);
      m.position.y = y * s * p.r;
      g.add(m);
    }
    g.position.z = z;
    p.g.add(g);
  };
  {
    const p = gauge(287, 331, R0, null, [225, '']);
    const c = card(p);
    airplane(p, 0.0025, 0.75, orange);
    const lub = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.006, 0.0008), orange);
    lub.position.set(0, R0 * 0.88, 0.003);
    p.g.add(lub);
    updaters.push((t) => c(t.hdg));
  }
  // ---------- vertical speed ----------
  {
    const a = (v: number) => {
      const s = Math.sign(v),
        m = Math.min(2000, Math.abs(v));
      return -90 + s * (m < 1000 ? m * 0.096 : 96 + (m - 1000) * 0.076);
    };
    const p = gauge(
      380,
      330,
      R0,
      dial((g) => {
        for (let v = -2000; v <= 2000; v += 100)
          if (v % 500 === 0 || Math.abs(v) < 1000) tick(g, a(v), v % 500 ? 214 : 196, 234, v % 500 ? 3 : 7);
        for (const v of [-2000, -1500, -1000, -500, 0, 500, 1000, 1500])
          label(g, `${Math.abs(v) / 100}`, a(v), 152, 47);
        text(g, 'VERTICAL', 292, 200, 21);
        text(g, 'SPEED', 292, 222, 21);
        text(g, '100 FT PER MIN', 290, 312, 16);
        text(g, 'UP', 150, 200, 20);
        text(g, 'DN', 150, 312, 20);
      }),
    );
    const n = needle(p, 0.84, 0.08, 0.003);
    hub(p);
    let v = 0;
    updaters.push((t, _s, dt) => {
      v += (t.vsFpm - v) * Math.min(1, dt * 1.2); // the real instrument lags
      n(a(v));
    });
  }
  // ---------- CDI 1 (ILS) and CDI 2 ----------
  for (const [x, y, ils] of [
    [473, 236, true],
    [473, 331, false],
  ] as [number, number, boolean][]) {
    const p = gauge(x, y, R0, null, [225, '']);
    const c = card(p, 0.97, 0.0009);
    c(RWY.hdgMag);
    const inner = new THREE.Mesh(
      disc,
      faceMat(
        dial((g) => {
          g.strokeStyle = INK;
          g.lineWidth = 5;
          for (let i = 1; i <= 5; i++)
            for (const s of [-1, 1]) {
              g.fillStyle = INK;
              g.beginPath();
              g.arc(256 + s * i * 40, 256, 7, 0, 7);
              g.fill();
              g.beginPath();
              g.arc(256, 256 + s * i * 40, 7, 0, 7);
              g.fill();
            }
          g.beginPath();
          g.arc(256, 256, 22, 0, 7);
          g.stroke();
          text(g, ils ? 'ILS' : 'VOR', 120, 130, 30);
        }),
      ),
    );
    inner.scale.setScalar(R0 * 0.62);
    inner.position.z = 0.0016;
    p.g.add(inner);
    const mk = (w: number, h: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.0006), needleMat);
      m.position.z = 0.003;
      m.userData.dyn = true;
      p.g.add(m);
      return m;
    };
    const lo = mk(0.0011, R0 * 1.16),
      gs = mk(R0 * 1.16, 0.0011);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.0035, 0.0006), M.red);
    flag.position.set(-R0 * 0.32, R0 * 0.28, 0.0036);
    flag.userData.dyn = true;
    p.g.add(flag);
    let lx = 0,
      gy = 0;
    updaters.push((t, _s, dt) => {
      const on = ils && t.ilsValid,
        k = Math.min(1, dt * 4);
      lx += ((on ? clamp(t.loc, -1, 1) : 0) - lx) * k;
      gy += ((on ? clamp(t.gs_dev, -1, 1) : ils ? 1 : 0) - gy) * k;
      lo.position.x = lx * R0 * 0.49;
      gs.position.y = gy * R0 * 0.49;
      gs.visible = ils;
      flag.visible = !on;
    });
  }
  // ---------- tachometer ----------
  {
    const a = (v: number) => -128 + (clamp(v, 0, 3500) / 3500) * 256;
    const p = gauge(
      384,
      425,
      R0,
      dial((g) => {
        arc(g, a(2100), a(2700), 226, 16, '#1f9a3c');
        tick(g, a(2700), 196, 238, 9, '#e3221a');
        for (let v = 0; v <= 3500; v += 100) tick(g, a(v), v % 500 ? 214 : 196, 234, v % 500 ? 3 : 7);
        for (let v = 0; v <= 3500; v += 500) label(g, `${v / 100}`, a(v), 154, 50);
        text(g, 'RPM', 256, 180, 34);
        text(g, 'x100', 256, 204, 20);
        g.fillStyle = '#000';
        g.fillRect(196, 330, 120, 34);
        text(g, '1284.6', 256, 348, 27);
        text(g, 'HOURS', 256, 382, 16);
      }),
    );
    const n = needle(p, 0.85, 0.08, 0.003);
    hub(p);
    updaters.push((t) => n(a(t.rpm)));
  }
  // ---------- twin engine gauges ----------
  const twin = (
    x: number,
    y: number,
    title: string,
    L: [string, string[]],
    Rr: [string, string[]],
    f: (t: Telemetry) => [number, number],
    green: [number, number][],
  ) => {
    const r = 27 * PX;
    const p = gauge(
      x,
      y,
      r,
      dial((g) => {
        text(g, title, 256, 74, 40);
        [L, Rr].forEach(([n, marks], i) => {
          const s = i ? 1 : -1,
            deg = (v: number) => s * (130 - v * 80);
          arc(
            g,
            Math.min(deg(green[i][0]), deg(green[i][1])),
            Math.max(deg(green[i][0]), deg(green[i][1])),
            214,
            20,
            '#1f9a3c',
          );
          marks.forEach((m, k) => {
            const v = k / (marks.length - 1);
            tick(g, deg(v), 190, 236, 8);
            label(g, m, deg(v), 146, 46);
          });
          text(g, n, 256 + s * 66, 410, 38);
        });
      }),
    );
    const mk = (s: number) => {
      const o = new THREE.Group(),
        m = new THREE.Mesh(new THREE.BoxGeometry(0.0016, r * 0.62, 0.0006), needleMat);
      m.position.y = r * 0.52;
      o.add(m);
      o.position.z = 0.003;
      o.userData.dyn = true;
      p.g.add(o);
      return (v: number) => (o.rotation.z = -s * (130 - clamp(v, 0, 1) * 80) * D2R);
    };
    const a = mk(-1),
      b = mk(1);
    hub(p, 0.16);
    updaters.push((t) => {
      const [u, v] = f(t);
      a(u);
      b(v);
    });
  };
  twin(
    48,
    324,
    'FUEL GAL',
    ['LEFT', ['0', '10', '26']],
    ['RIGHT', ['0', '10', '26']],
    (t) => [t.fuel / 200, t.fuel / 200 - 0.03],
    [
      [0.2, 1],
      [0.2, 1],
    ],
  );
  twin(
    112,
    321,
    'EGT  °F',
    ['EGT', ['', '', '']],
    ['GPH', ['0', '10', '20']],
    (t) => [(t.egt - 200) / 700, t.fuelFlow / 3.785 / 20],
    [
      [0.5, 0.8],
      [0, 0.6],
    ],
  );
  twin(
    60,
    393,
    'OIL',
    ['°F', ['75', '', '245']],
    ['PSI', ['0', '60', '115']],
    (t) => [(t.oilT - 24) / 94, t.rpm > 300 ? 0.35 + t.rpm / 9000 : 0],
    [
      [0.2, 0.9],
      [0.4, 0.8],
    ],
  );
  twin(
    120,
    390,
    'VAC  AMP',
    ['VAC', ['3', '5', '7']],
    ['AMP', ['-60', '0', '60']],
    (t) => [t.rpm > 600 ? 0.52 : 0, 0.55],
    [
      [0.4, 0.6],
      [0.45, 0.65],
    ],
  );

  // ---------- displays ----------
  const screens: {
    draw: (g: Ctx, t: Telemetry, s: PanelState) => void;
    g: Ctx;
    tex: THREE.Texture;
    every: number;
    acc: number;
  }[] = [];
  function screen(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    W: number,
    H: number,
    hz: number,
    draw: (g: Ctx, t: Telemetry, s: PanelState) => void,
  ) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    crispTexture(tex);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      crisp(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), 'screen'),
    );
    m.position.set(x, y, z);
    parent.add(m);
    pane(panes, m, tex);
    screens.push({ draw, g: c.getContext('2d'), tex, every: 1 / hz, acc: 99 });
    return m;
  }
  /** Rack-mounted unit in photo pixel coordinates. */
  const unit = (x0: number, y0: number, x1: number, y1: number) => {
    const w = (x1 - x0) * PX,
      h = (y1 - y0) * PX,
      m = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.012, 1, 0.002), M.black);
    m.position.set(px((x0 + x1) / 2), py((y0 + y1) / 2), PANEL_Z + 0.005);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    return PANEL_Z + 0.0113;
  };
  const knob = (x: number, y: number, r = 0.0068, z = PANEL_Z + 0.011) => {
    for (const [k, d] of [
      [1, 0.009],
      [0.62, 0.017],
    ]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * k * 0.94, r * k, d, 24).rotateX(Math.PI / 2), M.gloss);
      m.position.set(px(x), py(y), z + d / 2);
      m.castShadow = true;
      root.add(m);
    }
  };
  const keyGeo = keyCap(0.0088, 0.0046, 0.0026),
    keyMat = M.plastic(0x2b2c2e, 0.5);
  const keys = (xs: number[], y: number, z: number, s = 1) => {
    for (const x of xs) {
      const m = new THREE.Mesh(keyGeo, keyMat);
      m.scale.setScalar(s);
      m.position.set(px(x), py(y), z + 0.001);
      root.add(m);
    }
  };
  const seg = (g: Ctx, s: string, x: number, y: number, size: number, col: string, al: CanvasTextAlign = 'left') => {
    g.textAlign = al;
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.font = `bold ${size}px Menlo, "Courier New", monospace`;
    g.fillText(s, x, y);
  };
  const AMBER = '#ff8a3c';
  {
    let z = unit(538, 184, 704, 214); // audio panel
    keys([560, 578, 596, 614, 632, 650, 668], 193, z, 0.9);
    keys([596, 614, 632, 650], 205, z, 0.9);
    knob(549, 201, 0.0055);
    knob(692, 201, 0.0055);
    z = unit(538, 219, 698, 323); // multi-function display: terrain map
    screen(root, px(611), py(271), z + 0.0003, 128 * PX, 88 * PX, 512, 352, 5, drawMap);
    keys(
      [688, 688, 688, 688].map((x) => x),
      250,
      z,
    );
    for (let i = 0; i < 4; i++) keys([688], 240 + i * 14, z);
    knob(688, 309, 0.0062);
    targets.push({
      id: 'turn:range',
      label: 'MAP RANGE',
      pos: new THREE.Vector3(px(688), py(309), PANEL_Z + 0.029),
      r: 0.013,
      hot: 0,
      turn: true,
    });
    targets.push({
      id: 'auto',
      label: 'AUTOPILOT',
      pos: new THREE.Vector3(px(549), py(350), PANEL_Z + 0.029),
      r: 0.014,
      hot: 0,
    });
    z = unit(537, 326, 697, 377); // GPS
    screen(root, px(613), py(346), z + 0.0003, 92 * PX, 27 * PX, 368, 108, 3, (g, t) => {
      g.fillStyle = '#04120a';
      g.fillRect(0, 0, 368, 108);
      seg(g, `${RWY.icao} RWY ${RWY.id}`, 8, 20, 32, '#56e08a');
      seg(g, `DIS ${t.dme.toFixed(1)}`, 8, 55, 32, '#56e08a');
      seg(g, `GS ${t.gs.toFixed(0)}`, 212, 55, 32, '#56e08a');
      seg(g, `ALT ${(Math.round(t.altFt / 10) * 10).toFixed(0)}`, 8, 89, 32, '#56e08a');
      seg(g, `AGL ${Math.max(0, t.agl * 3.281).toFixed(0)}`, 200, 89, 32, '#56e08a');
    });
    keys([560, 578, 596, 614, 632, 650, 668], 370, z, 0.85);
    knob(549, 350);
    knob(683, 350);
    const radio = (x0: number, y0: number, x1: number, y1: number, a: string, b: string) => {
      const k = unit(x0, y0, x1, y1),
        cx = (x0 + x1) / 2;
      screen(root, px(cx), py(y0 + 15), k + 0.0003, (x1 - x0 - 16) * PX, 18 * PX, 576, 72, 0.2, (g) => {
        g.fillStyle = '#120403';
        g.fillRect(0, 0, 576, 72);
        [a, '121.50', b, '113.80'].forEach((s, i) => {
          seg(g, s, 8 + i * 144, 28, 36, AMBER);
          seg(g, ['COMM', 'STBY', 'NAV', 'STBY'][i], 8 + i * 144, 60, 20, '#c87038');
        });
      });
      knob(x0 + 38, y1 - 13);
      knob(cx + 2, y1 - 13);
      knob(x1 - 17, y1 - 13);
      keys([x0 + 16, x0 + 58, cx - 22, cx + 24, cx + 42], y1 - 13, k);
    };
    radio(533, 380, 697, 430, '119.70', RWY.freq);
    radio(728, 250, 884, 303, '132.65', '114.90');
    const xpdr = (x0: number, y0: number, x1: number, y1: number) => {
      const k = unit(x0, y0, x1, y1);
      screen(root, px((x0 + x1) / 2 - 10), py(y0 + 11), k + 0.0003, 118 * PX, 14 * PX, 472, 56, 1, (g, t) => {
        g.fillStyle = '#120403';
        g.fillRect(0, 0, 472, 56);
        seg(g, `FL ${String(Math.max(0, Math.round(t.altFt / 100))).padStart(3, '0')}`, 14, 30, 34, AMBER);
        seg(g, 'ALT  R', 200, 30, 24, AMBER);
        seg(g, '1200', 458, 30, 38, AMBER, 'right');
      });
      keys(
        Array.from({ length: 8 }, (_, i) => x0 + 14 + i * 15.5),
        y1 - 8,
        k,
        0.9,
      );
      knob(x1 - 11, (y0 + y1) / 2);
    };
    xpdr(533, 432, 697, 464);
    // clock / OAT, annunciators
    unit(76, 222, 131, 276);
    screen(root, px(103), py(249), PANEL_Z + 0.0116, 40 * PX, 34 * PX, 160, 136, 1, (g, _t, s) => {
      g.fillStyle = '#a7b09a';
      g.fillRect(0, 0, 160, 136);
      const m = Math.floor(s.time / 60),
        q = Math.floor(s.time % 60);
      seg(g, '18°C', 80, 38, 32, '#1a1d17', 'center');
      seg(g, `${String(m).padStart(2, '0')}:${String(q).padStart(2, '0')}`, 80, 96, 44, '#1a1d17', 'center');
    });
    screen(root, px(346), py(177), PANEL_Z + 0.001, 82 * PX, 22 * PX, 410, 110, 4, (g, t, s) => {
      g.fillStyle = '#090909';
      g.fillRect(0, 0, 410, 110);
      const on = Math.floor(s.time * 3) % 2 === 0;
      const w = (txt: string, x: number, y: number, lit: boolean, c: string) =>
        seg(g, txt, x, y, 28, lit ? c : '#1d1a18', 'center');
      w('L LOW FUEL R', 128, 30, t.fuel < 35, '#ffb020');
      w('OIL PRESS', 310, 30, t.rpm < 400, '#ff3020');
      w('STALL', 90, 80, t.stallWarn && on, '#ff3020');
      w('BRAKE', 210, 80, s.park, '#ffb020');
      w('PULL UP', 328, 80, t.agl < 70 && t.vsFpm < -1300 && !t.onGround && on, '#ff3020');
    });
  }

  void yellow;

  return {
    targets,
    /** speed, height, climb and engine dials, then the map and the radios */
    panes: () => [...dials, ...panes.filter((p) => p.size === undefined).slice(0, 3), ...small, ...panes.slice(3)],
    update(t: Telemetry, s: PanelState, dt: number) {
      for (const u of updaters) u(t, s, dt);
      level.value = mood.night > 0.5 ? Math.min(0.85, 0.5 * glow.dials.value) : 0.8 - 0.25 * mood.night;
      for (const m of lit) m.emissiveIntensity = 1 + 24 * glow.dials.value;
      for (const b of targets) b.hot = Math.max(0, b.hot - dt);
      let budget = 1; // at most one canvas upload per frame keeps the frame time flat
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

const relief = typeof document === 'undefined' ? null : document.createElement('canvas');
/** Heading-up terrain map with runway, localizer course and height colouring relative to the aircraft. */
export function drawMap(g: Ctx, t: Telemetry, s: PanelState, W = 512, H = 352) {
  const { flight, heightAt } = s,
    P = flight.pos;
  const range = s.radarRange * 1000,
    cx = W / 2,
    cy = H * 0.74,
    k = (H * 0.68) / range,
    hd = (t.hdg - frame.hdgMag) * D2R,
    sin = Math.sin(hd),
    cos = Math.cos(hd),
    C = 9;
  const h: number[][] = [];
  const nx = Math.ceil(W / C) + 1,
    ny = Math.ceil(H / C) + 1;
  for (let j = 0; j < ny; j++) {
    h[j] = [];
    for (let i = 0; i < nx; i++) {
      const f = (cy - (j + 0.5) * C) / k,
        r = ((i + 0.5) * C - cx) / k;
      h[j][i] = heightAt(P.x + f * sin + r * cos, P.z - f * cos + r * sin);
    }
  }
  // one small picture, enlarged softly: smooth hills instead of squares
  const pw = nx - 1,
    ph = ny - 1;
  if (relief.width !== pw || relief.height !== ph) {
    relief.width = pw;
    relief.height = ph;
  }
  const rg = relief.getContext('2d'),
    im = rg.createImageData(pw, ph);
  for (let j = 0; j < ph; j++)
    for (let i = 0; i < pw; i++) {
      const e = h[j][i],
        rel = e - Math.max(P.y, 60),
        shade = clamp(1 + ((e - h[j][i + 1] + (e - h[j + 1][i])) / (C / k)) * 1.6, 0.55, 1.5);
      let c: [number, number, number];
      if (e <= 0.3) c = [12, 38, 74];
      else if (!t.onGround && rel > -30) c = [190, 30, 22];
      else if (!t.onGround && rel > -150) c = [186, 140, 16];
      else {
        const v = clamp(e / 1100, 0, 1);
        c = [38 + v * 120, 84 + v * 18, 40 + v * 26];
      }
      const m = e <= 0.3 ? 1 : shade,
        q = (j * pw + i) * 4;
      im.data[q] = c[0] * m;
      im.data[q + 1] = c[1] * m;
      im.data[q + 2] = c[2] * m;
      im.data[q + 3] = 255;
    }
  rg.putImageData(im, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(relief, 0, 0, pw * C, ph * C);
  const S = (x: number, z: number): [number, number] => {
    const dx = x - P.x,
      dz = z - P.z;
    return [cx + (dx * cos + dz * sin) * k, cy - (dx * sin - dz * cos) * k];
  };
  /** a point on a runway: metres right of and along it */
  const on = (r: Runway, u: number, v: number) => S(...fromRunway(r, u, v));
  g.lineWidth = 2;
  g.strokeStyle = '#e24be0';
  g.setLineDash([9, 6]);
  g.beginPath();
  g.moveTo(...on(RWY, 0, RWY.thrZ));
  g.lineTo(...on(RWY, 0, RWY.thrZ + 18520));
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = Math.max(4, RWY.width * k);
  g.strokeStyle = '#f2f2f2';
  g.beginPath();
  for (const r of airportsIn(frame.region)) {
    g.moveTo(...on(r, 0, r.len / 2));
    g.lineTo(...on(r, 0, r.endZ));
  }
  g.stroke();
  if (airportsIn(frame.region).length > 1) {
    g.font = 'bold 23px Arial';
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    for (const r of airportsIn(frame.region)) {
      const [x, y] = on(r, 0, 0);
      if (x > 0 && x < W && y > 40 && y < H) g.fillText(r.icao, x + 10, y);
    }
  }
  g.strokeStyle = 'rgba(255,255,255,.5)';
  g.lineWidth = 1.5;
  for (const f of [0.5, 1]) {
    g.beginPath();
    g.arc(cx, cy, range * f * k, Math.PI * 1.12, Math.PI * 1.88);
    g.stroke();
  }
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(cx, cy - 15);
  g.lineTo(cx + 10, cy + 11);
  g.lineTo(cx, cy + 5);
  g.lineTo(cx - 10, cy + 11);
  g.fill();
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,.6)';
  g.fillRect(0, 0, W, 34);
  g.font = 'bold 29px Arial';
  g.fillStyle = '#9fe8b0';
  g.textAlign = 'left';
  g.fillText('TERRAIN', 8, 16);
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.fillText(`${String(Math.round(t.hdg) % 360 || 360).padStart(3, '0')}°M`, cx, 16);
  g.textAlign = 'right';
  g.fillStyle = '#9fe8b0';
  g.fillText(`${s.radarRange} km`, W - 8, 16);
}
