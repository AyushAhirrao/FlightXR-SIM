// Cabin interior: panel, glareshield, yokes, engine controls, switches, seats.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FLAPS, MIXTURE, PANEL_Z, px, PX, py, SUB_Z, THROTTLE, TRIM, YOKE } from './layout';
import { crisp } from './crisp';
import { boxUV, detail, type CabinMaterials } from './materials';

const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** Panel outline: straight sides, wide padded arch. `o` grows it outwards. */
function archShape(o = 0, bottom = py(478)) {
  const s = new THREE.Shape(),
    x = 0.505 + o,
    top = py(146) + o,
    y0 = py(300);
  s.moveTo(-x, bottom);
  s.lineTo(x, bottom);
  s.lineTo(x, y0);
  s.bezierCurveTo(x, py(205) + o, 0.44 + o * 0.7, py(158) + o, 0.3, top);
  s.quadraticCurveTo(0, py(136) + o, -0.3, top);
  s.bezierCurveTo(-0.44 - o * 0.7, py(158) + o, -x, py(205) + o, -x, y0);
  s.closePath();
  return s;
}

/** The painted metal panel face, drawn in photo pixel coordinates at 2.5x resolution. */
function panelTexture() {
  const K = 2.5,
    c = document.createElement('canvas');
  c.width = 1024 * K;
  c.height = 380 * K;
  const g = c.getContext('2d');
  g.scale(K, K);
  g.translate(0, -120);
  g.fillStyle = '#58595b';
  g.fillRect(0, 120, 1024, 380);
  for (let i = 0; i < 60000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    g.fillRect(Math.random() * 1024, 120 + Math.random() * 380, 1.1, 1.1);
  }
  // separate panel plates with shadow gaps
  const seam = (x0: number, y0: number, x1: number, y1: number) => {
    for (const [o, col] of [
      [0, 'rgba(8,8,9,0.9)'],
      [1.1, 'rgba(255,255,255,0.14)'],
    ] as [number, string][]) {
      g.strokeStyle = col;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(x0 + o, y0 + o);
      g.lineTo(x1 + o, y1 + o);
      g.stroke();
    }
  };
  seam(130, 160, 130, 478);
  seam(424, 150, 424, 478);
  seam(536, 140, 536, 478);
  seam(704, 140, 704, 478);
  seam(130, 378, 424, 378);
  const lab = (t: string, x: number, y: number, s = 6.5, col = '#e9e9e6', al: CanvasTextAlign = 'center') => {
    g.fillStyle = col;
    g.font = `600 ${s}px Arial, sans-serif`;
    g.textAlign = al;
    g.textBaseline = 'middle';
    t.split('\n').forEach((l, i) => g.fillText(l, x, y + i * s * 1.18));
  };
  lab('MANEUVERING SPEED\n105 KIAS AT 2550 LBS\n98 KIAS AT 2200 LBS\n90 KIAS AT 1900 LBS', 92, 178, 5);
  lab('WARNING', 60, 262, 6);
  lab('ASSURE THAT ALL\nCONTAMINANTS ARE REMOVED\nFROM FUEL BEFORE FLIGHT', 60, 270, 3.9);
  lab('#1', 520, 237, 7);
  lab('#2', 520, 332, 7);
  lab('WARNING', 208, 388, 5.5);
  lab('THIS SEAT MUST BE LOCKED IN POSITION BEFORE\nTAXI, TAKEOFF AND LANDING', 208, 396, 3.8);
  lab('SMOKING PROHIBITED', 770, 180, 7.5);
  g.fillStyle = '#e8e6df';
  g.fillRect(732, 190, 74, 26);
  lab('COMPASS CORRECTION', 769, 195, 4, '#222');
  lab('FOR   N   30   60   E   120  150', 769, 202, 3.6, '#222');
  lab('STEER  0   29   61   91  119  149', 769, 209, 3.6, '#222');
  // registration plate
  g.fillStyle = '#17181a';
  g.fillRect(196, 168, 56, 14);
  lab('N172SF', 224, 175.5, 9);
  g.fillStyle = '#0c0d0e';
  g.fillRect(304, 165, 84, 24); // annunciator
  g.fillStyle = '#17181a';
  g.fillRect(448, 168, 62, 22);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

function textPlane(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, W: number, H: number) => void,
  res = 3000,
) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * res);
  c.height = Math.ceil(h * res);
  draw(c.getContext('2d'), c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      map: t,
      transparent: true,
      roughness: 0.7,
      envMapIntensity: 0.85,
      depthWrite: false,
    }),
  );
}

export interface PokeTarget {
  id: string;
  pos: THREE.Vector3;
  r: number;
  hot: number;
  /** shown next to the pointer */
  label?: string;
  /** a knob: turned by pinching and twisting, with a thumbstick, or with the mouse wheel */
  turn?: boolean;
  /** out of the panel, towards the hand; straight back if left out */
  n?: THREE.Vector3;
  /** present setting, shown under the name */
  value?: () => string;
  /** the part that turns with it, about its own y axis */
  spin?: THREE.Object3D;
}

export function buildCabin(M: CabinMaterials) {
  const root = new THREE.Group(),
    targets: PokeTarget[] = [];
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = root) => {
    const o = new THREE.Mesh(g, m);
    p.add(o);
    return o;
  };
  const rbox = (
    w: number,
    h: number,
    d: number,
    r: number,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
    p: THREE.Object3D = root,
    uv = 9,
  ) => {
    const o = mesh(
      boxUV(new RoundedBoxGeometry(w, h, d, detail(w, h, d), Math.min(r, w / 2.01, h / 2.01, d / 2.01)), uv),
      m,
      p,
    );
    o.position.set(x, y, z);
    return o;
  };
  const cyl = (r0: number, r1: number, h: number, m: THREE.Material, p: THREE.Object3D = root, seg = 24) =>
    mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m, p);
  // every placard shares one texture and material, so they all merge into a single draw call
  const atlas = document.createElement('canvas');
  atlas.width = atlas.height = 1024;
  const ag = atlas.getContext('2d'),
    atlasTex = new THREE.CanvasTexture(atlas);
  atlasTex.colorSpace = THREE.SRGBColorSpace;
  atlasTex.anisotropy = 8;
  const atlasMat = crisp(
    new THREE.MeshStandardMaterial({
      map: atlasTex,
      transparent: true,
      roughness: 0.7,
      envMapIntensity: 0.85,
      depthWrite: false,
    }),
    'print',
  );
  let ax = 2,
    ay = 2,
    rowH = 0;
  const label = (s: string, x: number, y: number, z: number, size = 0.0052, p: THREE.Object3D = root, w = 0.09) => {
    const lines = s.split('\n'),
      h = size * 1.42 * lines.length,
      W = Math.ceil(w * 3000),
      H = Math.ceil(h * 3000);
    if (ax + W > 1022) {
      ax = 2;
      ay += rowH + 2;
      rowH = 0;
    }
    ag.fillStyle = '#e8e8e4';
    ag.font = `700 ${size * 3350}px "Arial Narrow", Arial, sans-serif`;
    ag.textAlign = 'center';
    ag.textBaseline = 'middle';
    lines.forEach((l, i) => ag.fillText(l, ax + W / 2, ay + (H * (i + 0.5)) / lines.length, W - 2));
    const g = new THREE.PlaneGeometry(w, h),
      uv = g.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, (ax + uv.getX(i) * W) / 1024, 1 - (ay + (1 - uv.getY(i)) * H) / 1024);
    ax += W + 2;
    rowH = Math.max(rowH, H);
    const o = mesh(g, atlasMat, p);
    o.position.set(x, y, z);
    return o;
  };

  // ---------- main panel ----------
  {
    const g = new THREE.ExtrudeGeometry(archShape(), { depth: 0.004, bevelEnabled: false, curveSegments: 40 });
    const p = g.attributes.position,
      uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) / PX + 512) / 1024, 1 - (0.215 - p.getY(i)) / PX / 380);
    const m = mesh(
      g,
      new THREE.MeshStandardMaterial({
        map: panelTexture(),
        roughness: 0.68,
        envMapIntensity: 0.85,
        normalMap: M.grain,
        normalScale: new THREE.Vector2(0.07, 0.07),
      }),
    );
    m.position.z = PANEL_Z - 0.004;
    // screws
    const sc = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.0036, 0.004, 0.0022, 12).rotateX(Math.PI / 2),
        M.steel,
        40,
      ),
      sl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0052, 0.0009, 0.0006), M.blackMatt, 40),
      X = new THREE.Matrix4();
    const at: [number, number][] = [
      [142, 172],
      [124, 250],
      [139, 370],
      [139, 470],
      [280, 158],
      [414, 168],
      [414, 370],
      [414, 470],
      [434, 160],
      [527, 160],
      [434, 470],
      [527, 470],
      [716, 160],
      [716, 470],
      [825, 170],
      [925, 215],
      [985, 300],
      [985, 460],
      [850, 470],
      [716, 310],
      [40, 300],
      [28, 460],
      [120, 470],
      [72, 215],
      [139, 285],
      [280, 470],
      [434, 285],
      [527, 285],
      [900, 360],
      [780, 360],
    ];
    at.forEach(([x, y], i) => {
      X.makeRotationZ(i * 1.7).setPosition(px(x), py(y), PANEL_Z + 0.001);
      sc.setMatrixAt(i, X);
      sl.setMatrixAt(i, X.setPosition(px(x), py(y), PANEL_Z + 0.0022));
    });
    sc.count = sl.count = at.length;
    root.add(sc, sl);
  }
  // ---------- glareshield: padded lip and deck ----------
  {
    const pts = archShape(0.018)
      .getSpacedPoints(120)
      .filter((p) => p.y > py(240)); // both ends stay buried in the side walls
    pts.sort((a, b) => Math.atan2(a.x, a.y + 0.6) - Math.atan2(b.x, b.y + 0.6));
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => V(p.x, p.y, PANEL_Z + 0.035)));
    const lip = mesh(new THREE.TubeGeometry(curve, 110, 0.021, 14), M.pad);
    const uv = lip.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 12, uv.getY(i) * 1.2);
    const P: number[] = [],
      I: number[] = [],
      U: number[] = [];
    pts.forEach((p, i) => {
      for (const [o, z] of [
        [0.006, PANEL_Z + 0.04],
        [0.012, PANEL_Z - 0.03],
        [-0.004, PANEL_Z - 0.12],
      ]) {
        P.push(p.x * (1 + o * 0.3), p.y + o, z);
        U.push(p.x * 9, z * 9);
      }
      if (i)
        for (let k = 0; k < 2; k++) {
          const a = (i - 1) * 3 + k;
          I.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    g.computeVertexNormals();
    const deck = M.pad.clone();
    deck.side = THREE.DoubleSide;
    mesh(g, deck);
  }
  // ---------- lower panel (black) ----------
  const lowTop = py(480),
    lowBot = py(566);
  rbox(1.0, lowTop - lowBot, 0.03, 0.008, M.black, 0, (lowTop + lowBot) / 2, SUB_Z - 0.015);
  rbox(1.0, 0.018, 0.05, 0.008, M.blackMatt, 0, lowBot - 0.002, SUB_Z - 0.004); // knee roll
  rbox(0.98, 0.1, 0.008, 0.002, M.blackMatt, 0, lowTop, PANEL_Z - 0.012); // closes the joint between the panels
  rbox(1.02, 0.42, 0.02, 0.005, M.blackMatt, 0, lowBot - 0.22, -1.02); // firewall
  const sz = SUB_Z + 0.001;

  // ignition key
  {
    const x = px(97),
      y = py(520),
      z = SUB_Z;
    cyl(0.016, 0.017, 0.008, M.steel)
      .rotateX(Math.PI / 2)
      .position.set(x, y, z + 0.004);
    const key = new THREE.Group();
    key.position.set(x, y, z + 0.01);
    rbox(0.004, 0.022, 0.03, 0.002, M.chrome, 0, 0, 0.012, key);
    cyl(0.013, 0.013, 0.004, M.black, key).rotateZ(Math.PI / 2).position.z = 0.03;
    root.add(key);
    label('OFF  R  L  BOTH  START', x, y + 0.025, sz, 0.0045);
    targets.push({ id: 'start', label: 'START ENGINE', pos: V(x, y, z + 0.034), r: 0.026, hot: 0 });
    root.userData.key = key;
  }
  // rocker switches
  const rockers: Record<string, THREE.Object3D> = {};
  const names = ['MASTER', 'FUEL\nPUMP', 'BCN', 'LAND', 'TAXI', 'NAV', 'STROBE', 'PITOT\nHEAT'];
  names.forEach((n, i) => {
    const x = px(150 + i * 23.5 + (i ? 10 : 0)),
      y = py(521);
    rbox(0.018, 0.03, 0.006, 0.002, M.blackMatt, x, y, SUB_Z + 0.001);
    const r = rbox(0.0135, 0.025, 0.012, 0.0025, i ? M.plastic(0x1a1a1c, 0.35) : M.red, x, y, SUB_Z + 0.004);
    r.rotation.x = n === 'LAND' ? 0.22 : -0.22;
    rockers[n] = r;
    label(n, x, y + 0.023, sz, 0.0042, root, 0.024);
    const act = { LAND: 'lights', BCN: 'ext:beacon', NAV: 'ext:nav', STROBE: 'ext:strobe', TAXI: 'ext:taxi' }[n],
      name = { LAND: 'LANDING LIGHT', BCN: 'BEACON', NAV: 'NAV LIGHTS', STROBE: 'STROBES', TAXI: 'TAXI LIGHT' }[n];
    if (act) targets.push({ id: act, label: name, pos: V(x, y, SUB_Z + 0.013), r: 0.0125, hot: 0 });
  });
  // dimmer knobs
  for (const [x, y, t] of [
    [468, 508, 'PANEL LT'],
    [468, 548, 'RADIO LT'],
  ] as [number, number, string][]) {
    const k = new THREE.Group();
    k.position.set(px(x), py(y), SUB_Z);
    k.rotation.x = Math.PI / 2;
    k.userData.dyn = true;
    root.add(k);
    cyl(0.009, 0.0105, 0.016, M.black, k).position.y = 0.008;
    rbox(0.0016, 0.0012, 0.007, 0.0004, M.white, 0, 0.0164, -0.0045, k);
    const dial = t === 'PANEL LT';
    targets.push({
      id: dial ? 'turn:panel' : 'turn:screens',
      label: dial ? 'PANEL LIGHT' : 'SCREEN BRIGHTNESS',
      pos: V(px(x), py(y), SUB_Z + 0.02),
      r: 0.014,
      hot: 0,
      turn: true,
      spin: k,
    });
    cyl(0.006, 0.006, 0.02, M.chrome, k).position.y = 0.0075;
    label(t, px(x), py(y) + 0.017, sz, 0.004, root, 0.04);
  }
  // parking brake handle
  const park = new THREE.Group();
  park.position.set(px(92), py(556), SUB_Z);
  cyl(0.004, 0.004, 0.07, M.chrome, park).rotateX(Math.PI / 2).position.z = -0.01;
  rbox(0.05, 0.014, 0.014, 0.006, M.black, 0, 0, 0.026, park);
  root.add(park);
  label('PARKING BRAKE', px(92), py(556) + 0.0155, sz + 0.004, 0.0042);
  targets.push({ id: 'park', label: 'PARKING BRAKE', pos: V(px(92), py(556), SUB_Z + 0.034), r: 0.026, hot: 0 });

  // ---------- throttle and mixture ----------
  const plunger = (x: number, y: number, knob: (g: THREE.Group) => void) => {
    const nut = cyl(0.013, 0.013, 0.008, M.steel, root, 6);
    nut.rotation.x = Math.PI / 2;
    nut.position.set(x, y, SUB_Z + 0.004);
    const g = new THREE.Group();
    root.add(g);
    const shaft = mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.16, 16).rotateX(Math.PI / 2), M.chrome, g);
    shaft.position.z = -0.082;
    knob(g);
    return g;
  };
  const lathe = (p: [number, number][], m: THREE.Material, g: THREE.Object3D) =>
    mesh(
      new THREE.LatheGeometry(
        p.map(([r, z]) => new THREE.Vector2(r, z)),
        36,
      ).rotateX(Math.PI / 2),
      m,
      g,
    );
  const throttle = plunger(THROTTLE.x, THROTTLE.y, (g) => {
    lathe(
      [
        [0.008, -0.022],
        [0.0105, -0.018],
        [0.0105, -0.012],
        [0.016, -0.009],
        [0.0195, -0.003],
        [0.02, 0.003],
        [0.0175, 0.009],
        [0.01, 0.0125],
        [0, 0.0132],
      ],
      M.gloss,
      g,
    );
  });
  const mixture = plunger(MIXTURE.x, MIXTURE.y, (g) => {
    const p: THREE.Vector2[] = [];
    lathe(
      [
        [0.007, -0.02],
        [0.0095, -0.016],
        [0.0095, -0.008],
        [0.017, -0.006],
        [0.0185, 0.0],
        [0.017, 0.006],
        [0.0085, 0.0085],
        [0.0085, 0.006],
        [0, 0.006],
      ],
      M.red,
      g,
    );
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2,
        r = mesh(new THREE.SphereGeometry(0.0042, 8, 6).scale(1, 1, 1.6), M.red, g);
      r.position.set(Math.cos(a) * 0.0165, Math.sin(a) * 0.0165, 0);
    }
    void p;
  });
  label('THROTTLE\nPUSH OPEN', THROTTLE.x - 0.004, THROTTLE.y + 0.028, sz, 0.0045);
  label('MIXTURE\nPULL LEAN', MIXTURE.x + 0.004, MIXTURE.y + 0.032, sz, 0.0045);
  {
    const alt = cyl(0.007, 0.007, 0.012, M.red);
    alt.rotateX(Math.PI / 2).position.set(px(553), py(545), SUB_Z + 0.01);
    label('ALT STATIC AIR', px(553), py(545) - 0.013, sz, 0.0036);
  }

  // ---------- flap switch ----------
  const flap = new THREE.Group();
  {
    const h = FLAPS.step * 3 + 0.03,
      cy = FLAPS.y0 - FLAPS.step * 1.5;
    rbox(0.062, h + 0.012, 0.008, 0.004, M.plastic(0x17181a, 0.45), FLAPS.x + 0.008, cy, SUB_Z + 0.003);
    rbox(0.008, h - 0.004, 0.003, 0.0012, M.blackMatt, FLAPS.x, cy, SUB_Z + 0.007);
    const scale = textPlane(0.036, h, (g, W, H) => {
      g.fillStyle = '#eee';
      g.strokeStyle = '#eee';
      g.textBaseline = 'middle';
      g.lineWidth = 4;
      ['UP', '10°', '20°', 'FULL'].forEach((t, i) => {
        const y = ((0.015 + i * FLAPS.step) / h) * H;
        g.font = `bold ${t.length > 3 ? 23 : 28}px Arial`;
        g.beginPath();
        g.moveTo(4, y);
        g.lineTo(26, y);
        g.stroke();
        g.fillText(t, 34, y);
      });
      // white arc of the flap operating range
      g.fillStyle = '#fff';
      g.fillRect(0, (0.015 / h) * H, 4, ((FLAPS.step * 3) / h) * H);
    });
    scale.position.set(FLAPS.x + 0.024, cy, SUB_Z + 0.0078);
    root.add(scale);
    label('WING FLAPS', FLAPS.x + 0.006, FLAPS.y0 + 0.025, sz + 0.001, 0.0048);
    root.add(flap);
    flap.position.set(FLAPS.x, FLAPS.y0, SUB_Z + 0.006);
    rbox(0.005, 0.007, 0.03, 0.002, M.steel, 0, 0, 0.015, flap);
    rbox(0.026, 0.01, 0.026, 0.004, M.white, 0, 0, 0.04, flap);
  }
  // flap position indicator needle next to the scale
  const flapInd = rbox(0.009, 0.0022, 0.002, 0.0009, M.red, FLAPS.x - 0.012, FLAPS.y0, SUB_Z + 0.0085);

  // ---------- pedestal: trim wheel, fuel selector ----------
  rbox(0.15, 0.5, 0.2, 0.012, M.black, px(514), -0.49, -0.75);
  const trim = new THREE.Group();
  {
    trim.position.set(TRIM.x, TRIM.y, TRIM.z);
    const w = mesh(new THREE.CylinderGeometry(TRIM.r, TRIM.r, 0.02, 48).rotateZ(Math.PI / 2), M.black, trim);
    w.name = 'trim';
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2,
        r = rbox(
          0.021,
          0.004,
          0.004,
          0.0015,
          i ? M.blackMatt : M.white,
          0,
          Math.sin(a) * TRIM.r,
          Math.cos(a) * TRIM.r,
          trim,
        );
      r.rotation.x = -a;
    }
    root.add(trim);
    targets.push({
      id: 'turn:trim',
      label: 'TRIM WHEEL',
      pos: V(TRIM.x, TRIM.y, TRIM.z + TRIM.r + 0.002),
      r: 0.022,
      hot: 0,
      turn: true,
    });
    label('NOSE\nDOWN', TRIM.x, TRIM.y + 0.079, TRIM.z - 0.0185, 0.0045, root, 0.03);
    label('NOSE\nUP', TRIM.x, TRIM.y - 0.082, TRIM.z - 0.0185, 0.0045, root, 0.03);
  }
  const trimInd = rbox(0.008, 0.003, 0.004, 0.001, M.white, TRIM.x + 0.018, TRIM.y, -0.648);
  {
    // hand microphone and coiled cord on the pedestal
    rbox(0.05, 0.075, 0.025, 0.01, M.black, px(545), -0.345, -0.638);
    rbox(0.036, 0.03, 0.004, 0.002, M.steel, px(545), -0.33, -0.624);
    const pts = Array.from({ length: 220 }, (_, i) => {
      const t = i / 219,
        a = t * 60;
      return V(
        px(590) + Math.cos(a) * 0.007 + 0.03 * Math.sin(t * 3.1),
        -0.3 - t * 0.25 - Math.sin(t * 3.14) * 0.05,
        -0.64 + Math.sin(a) * 0.007,
      );
    });
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 420, 0.0022, 5), M.black);
    // fuel selector on the floor
    cyl(0.045, 0.048, 0.02, M.black).position.set(px(514), -0.63, -0.56);
    rbox(0.016, 0.016, 0.08, 0.006, M.red, px(514), -0.612, -0.56);
  }

  // ---------- control wheels ----------
  const yokes: { slide: THREE.Group; wheel: THREE.Group; shaft: THREE.Mesh }[] = [];
  const emblem = textPlane(0.044, 0.026, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#e6e8ea');
    gr.addColorStop(0.5, '#8d9196');
    gr.addColorStop(1, '#d4d6d9');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(W / 2, H / 2, W / 2 - 1, H / 2 - 1, 0, 0, 7);
    g.fill();
    g.fillStyle = '#15171a';
    g.font = 'italic bold 34px Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('172', W / 2, H / 2 + 2);
  });
  for (const cx of [YOKE.cx, -YOKE.cx - 0.005]) {
    const col = cyl(0.026, 0.03, 0.022, M.black);
    col.rotateX(Math.PI / 2).position.set(cx, YOKE.cy, PANEL_Z + 0.01);
    const shaft = mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 1, 24).rotateX(Math.PI / 2), M.steel);
    const slide = new THREE.Group(),
      wheel = new THREE.Group();
    slide.position.set(cx, YOKE.cy, YOKE.z0);
    slide.add(wheel);
    root.add(slide);
    // hub: tapered block with rounded edges
    const hs = new THREE.Shape();
    hs.moveTo(-0.028, 0.04);
    hs.quadraticCurveTo(-0.029, 0.047, -0.021, 0.047);
    hs.lineTo(0.021, 0.047);
    hs.quadraticCurveTo(0.029, 0.047, 0.028, 0.04);
    hs.lineTo(0.043, -0.05);
    hs.quadraticCurveTo(0.043, -0.062, 0.032, -0.063);
    hs.lineTo(-0.032, -0.063);
    hs.quadraticCurveTo(-0.043, -0.062, -0.043, -0.05);
    hs.closePath();
    mesh(
      new THREE.ExtrudeGeometry(hs, {
        depth: 0.022,
        bevelThickness: 0.008,
        bevelSize: 0.007,
        bevelSegments: 5,
        curveSegments: 10,
      }),
      M.gloss,
      wheel,
    ).position.z = -0.018;
    // arms and grips: a swept elliptical tube, thicker at the grip
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3(
        [
          V(0.02, -0.045),
          V(0.065, -0.055),
          V(0.108, -0.056),
          V(0.138, -0.044),
          V(0.147, -0.014),
          V(0.142, 0.03),
          V(0.133, 0.07),
          V(0.122, 0.105),
        ].map((p) => V(p.x * s, p.y)),
      );
      const g = new THREE.TubeGeometry(c, 60, 0.0135, 18),
        p = g.attributes.position;
      for (let i = 0; i <= 60; i++) {
        const q = c.getPointAt(i / 60),
          f = i / 60,
          k =
            f < 0.45
              ? 0.92
              : 1.0 +
                0.16 * Math.min(1, (f - 0.45) * 5) +
                0.035 * Math.sin((f - 0.5) * 75) * (f > 0.55 && f < 0.93 ? 1 : 0);
        for (let j = 0; j <= 18; j++) {
          const n = i * 19 + j;
          p.setXYZ(n, q.x + (p.getX(n) - q.x) * k, q.y + (p.getY(n) - q.y) * k, p.getZ(n) * k * 1.22);
        }
      }
      g.computeVertexNormals();
      mesh(g, M.gloss, wheel);
      // horn top with its silver switch plate
      const cap = new THREE.Group();
      cap.position.set(0.1205 * s, 0.111, 0);
      cap.rotation.z = 0.28 * s;
      rbox(0.036, 0.016, 0.042, 0.007, M.gloss, 0, 0, 0, cap);
      rbox(0.027, 0.004, 0.033, 0.002, M.steel, 0, 0.008, 0, cap);
      if (s < 0) {
        rbox(0.006, 0.006, 0.013, 0.002, M.blackMatt, -0.004, 0.011, 0.004, cap);
        cyl(0.0045, 0.0045, 0.006, M.red, cap).position.set(0.007, 0.011, -0.006);
      }
      wheel.add(cap);
    }
    const e = emblem.clone();
    e.position.set(0, -0.032, 0.0125);
    wheel.add(e);
    yokes.push({ slide, wheel, shaft });
  }

  // ---------- magnetic compass, bolted to the top of the glareshield ----------
  const CX = px(530),
    CR = 0.0395, // the card is a drum
    ARC = 0.27; // share of it that is drawn, wider than the window so it can be read from both seats
  const deckTop =
    archShape(0.018)
      .getSpacedPoints(240)
      .filter((q) => q.y > 0)
      .reduce((m, q) => (Math.abs(q.x - CX) < Math.abs(m.x - CX) ? q : m)).y + 0.01;
  const bowl = new THREE.Group();
  bowl.position.set(CX, deckTop + 0.052, -0.795);
  root.add(bowl);
  {
    const shell = M.plastic(0x17181a, 0.5);
    // housing: a short barrel behind a square face, closed at the back by a shallow dome
    const barrel = mesh(new THREE.CylinderGeometry(0.031, 0.029, 0.034, 36).rotateX(Math.PI / 2), shell, bowl);
    barrel.position.z = -0.012;
    const dome = mesh(new THREE.SphereGeometry(0.029, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), shell, bowl);
    dome.rotation.x = -Math.PI / 2;
    dome.scale.y = 0.45;
    dome.position.z = -0.029;
    const rect = (q: THREE.Shape | THREE.Path, w: number, h: number, r: number) => {
      q.moveTo(-w + r, -h);
      q.lineTo(w - r, -h);
      q.quadraticCurveTo(w, -h, w, -h + r);
      q.lineTo(w, h - r);
      q.quadraticCurveTo(w, h, w - r, h);
      q.lineTo(-w + r, h);
      q.quadraticCurveTo(-w, h, -w, h - r);
      q.lineTo(-w, -h + r);
      q.quadraticCurveTo(-w, -h, -w + r, -h);
    };
    const face = new THREE.Shape(),
      hole = new THREE.Path();
    rect(face, 0.034, 0.029, 0.009);
    rect(hole, 0.0245, 0.0125, 0.003);
    face.holes.push(hole);
    const bezel = mesh(
      new THREE.ExtrudeGeometry(face, {
        depth: 0.013,
        bevelEnabled: true,
        bevelSize: 0.0015,
        bevelThickness: 0.0015,
        bevelSegments: 2,
        curveSegments: 8,
      }),
      shell,
      bowl,
    );
    bezel.position.z = 0.004;
    for (const [x, y] of [
      [-0.027, 0.022],
      [0.027, 0.022],
      [-0.027, -0.022],
      [0.027, -0.022],
    ]) {
      const k = cyl(0.0022, 0.0022, 0.002, M.steel, bowl, 12);
      k.rotation.x = Math.PI / 2;
      k.position.set(x, y, 0.0188);
    }
    // small cover of the two adjusting screws under the window
    rbox(0.026, 0.0065, 0.003, 0.0012, M.black, 0, -0.0195, 0.0185, bowl);
    // bracket: foot screwed to the deck, short neck into the housing
    rbox(0.05, 0.005, 0.044, 0.002, M.black, 0, -0.05, -0.006, bowl);
    rbox(0.024, 0.03, 0.02, 0.004, M.black, 0, -0.037, -0.006, bowl);
    for (const x of [-0.019, 0.019]) cyl(0.0028, 0.0028, 0.002, M.steel, bowl, 12).position.set(x, -0.047, -0.006);
  }
  const compass = new THREE.Mesh(
    new THREE.CylinderGeometry(CR, CR, 0.027, 32, 1, true, -ARC * Math.PI, 2 * ARC * Math.PI),
    new THREE.MeshStandardMaterial({ roughness: 0.7, envMapIntensity: 0.85 }),
  );
  {
    const c = document.createElement('canvas');
    c.width = 1440;
    c.height = 90;
    const g = c.getContext('2d');
    g.fillStyle = '#070707';
    g.fillRect(0, 0, 1440, 90);
    g.fillStyle = g.strokeStyle = '#f2efe2';
    g.font = 'bold 44px Arial';
    g.textAlign = 'center';
    for (let d = 0; d < 360; d += 5) {
      const x = 1440 - d * 4;
      g.fillRect((x % 1440) - 1.5, 90 - (d % 10 ? 16 : 28), 3, 30);
      if (d % 30 === 0) for (const o of [0, 1440, -1440]) g.fillText(d % 90 ? `${d / 10}` : 'NESW'[d / 90], x + o, 46);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(ARC, 1);
    const m = compass.material;
    m.map = t;
    m.emissive.set(0x222018);
    compass.position.z = 0.0125 - CR; // the front of the drum lies just behind the window
    bowl.add(compass);
    const lub = rbox(0.0009, 0.0232, 0.001, 0.0004, M.red, 0, 0, 0.0142, bowl);
    lub.castShadow = false;
  }

  // ---------- seats, floor, pedals, visors ----------
  mesh(boxUV(new THREE.BoxGeometry(0.98, 0.02, 2.5), 3), M.carpet).position.set(0, -0.665, 0.2);
  for (const x of [-0.235, 0.235]) {
    const s = new THREE.Group();
    s.position.set(x, 0, 0.12);
    root.add(s);
    rbox(0.42, 0.12, 0.46, 0.05, M.seat, 0, -0.38, -0.05, s, 3);
    rbox(0.1, 0.115, 0.44, 0.045, M.seatDark, -0.175, -0.365, -0.05, s, 3);
    rbox(0.1, 0.115, 0.44, 0.045, M.seatDark, 0.175, -0.365, -0.05, s, 3);
    const back = new THREE.Group();
    back.position.set(0, -0.33, 0.2);
    back.rotation.x = 0.2;
    s.add(back);
    rbox(0.4, 0.62, 0.11, 0.05, M.seat, 0, 0.32, 0, back, 3);
    rbox(0.09, 0.58, 0.13, 0.05, M.seatDark, -0.165, 0.31, -0.015, back, 3);
    rbox(0.09, 0.58, 0.13, 0.05, M.seatDark, 0.165, 0.31, -0.015, back, 3);
    rbox(0.24, 0.15, 0.09, 0.045, M.seatDark, 0, 0.74, 0, back, 3);
    for (const k of [-0.06, 0.06]) cyl(0.006, 0.006, 0.12, M.chrome, back).position.set(k, 0.64, 0);
    rbox(0.045, 0.6, 0.006, 0.002, M.fabric, 0.12, 0.33, -0.075, back).rotation.z = 0.25;
    for (const k of [-0.16, 0.16]) rbox(0.03, 0.18, 0.4, 0.008, M.steel, k, -0.55, -0.03, s);
    // rear bench
    rbox(0.44, 0.13, 0.42, 0.05, M.seat, x, -0.4, 0.98, root, 3);
    rbox(0.44, 0.56, 0.12, 0.05, M.seat, x, -0.08, 1.24, root, 3).rotation.x = 0.2;
    // visor
    const v = rbox(0.34, 0.012, 0.13, 0.005, M.plastic(0x8b867c, 0.8), x, 0.625, -0.27, root);
    v.rotation.x = -0.1;
  }
  const pedals = [-0.31, -0.165, 0.16, 0.305].map((x) => {
    const p = new THREE.Group();
    p.position.set(x, -0.56, -0.93);
    root.add(p);
    rbox(0.085, 0.11, 0.014, 0.004, M.steel, 0, 0, 0, p).rotation.x = -0.35;
    for (let i = 0; i < 4; i++)
      rbox(0.08, 0.008, 0.008, 0.002, M.blackMatt, 0, -0.036 + i * 0.024, 0.012 - (i - 1.5) * 0.008, p);
    return p;
  });
  for (const s of [-1, 1]) {
    rbox(0.045, 0.05, 0.42, 0.02, M.seatDark, s * 0.495, -0.12, -0.05, root, 3); // armrest
    const h = rbox(0.012, 0.018, 0.1, 0.006, M.chrome, s * 0.505, -0.03, 0.12);
    h.rotation.x = 0.1;
    // vent eyeballs in the wing root
    const e = mesh(new THREE.SphereGeometry(0.03, 20, 14), M.black);
    e.position.set(s * 0.4, 0.61, -0.4);
    cyl(0.017, 0.012, 0.01, M.blackMatt).position.set(s * 0.396, 0.585, -0.384);
  }

  for (const o of [
    ...Object.values(rockers),
    throttle,
    mixture,
    flap,
    flapInd,
    trim,
    trimInd,
    park,
    root.userData.key as THREE.Object3D,
    compass,
    ...pedals,
  ])
    o.userData.dyn = true;
  for (const y of yokes) y.slide.userData.dyn = y.wheel.userData.dyn = y.shaft.userData.dyn = true;

  return {
    root,
    targets,
    throttle,
    mixture,
    flap,
    flapInd,
    trim,
    trimInd,
    yokes,
    park,
    rockers,
    pedals,
    compass,
  };
}
export type Cabin = ReturnType<typeof buildCabin>;
