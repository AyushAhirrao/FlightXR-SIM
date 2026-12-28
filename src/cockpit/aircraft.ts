// Procedural single-engine light aircraft (Cessna-172 class): exterior + cockpit + animated controls + hands.
// Aircraft-local axes: x right, y up, z back (nose = -z). Origin = centre of gravity.
import * as THREE from 'three';
import { createCockpitMaterials, type CockpitMaterials } from './materials';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const EYE = new THREE.Vector3(-0.35, 0.42, -0.1);
// Two-handed yoke ("ram's horn"): the wheel turns about the column axis (roll) and the whole yoke slides along it (pitch).
export const YOKE = {
  cx: -0.35,
  cy: -0.16,
  z0: -0.4,
  travel: 0.1,
  rollMax: 1.0,
  gripX: 0.19,
  gripY: 0.09,
  columnZ: -0.62,
};
export const THROTTLE = { x: 0.02, y: -0.36, zIdle: -0.4, zFull: -0.58 };
export const FLAPS = { pivot: new THREE.Vector3(0.17, -0.42, -0.2), len: 0.26, angUp: 0.45, angStep: 0.3 };
export const PANEL_Z = -0.78;

export function yokeGrip(side: 'left' | 'right', roll: number, pitch: number, out = new THREE.Vector3()) {
  const sx = side === 'left' ? -1 : 1,
    ang = -roll * YOKE.rollMax;
  const x = sx * YOKE.gripX,
    y = YOKE.gripY;
  return out.set(
    YOKE.cx + x * Math.cos(ang) - y * Math.sin(ang),
    YOKE.cy + x * Math.sin(ang) + y * Math.cos(ang),
    YOKE.z0 + pitch * YOKE.travel,
  );
}
export function throttleGrip(t, out = new THREE.Vector3()) {
  return out.set(THROTTLE.x, THROTTLE.y, THREE.MathUtils.lerp(THROTTLE.zIdle, THROTTLE.zFull, t));
}
export function flapsGrip(notch, out = new THREE.Vector3()) {
  const th = FLAPS.angUp - FLAPS.angStep * notch;
  return out.set(0, FLAPS.len * Math.cos(th), FLAPS.len * Math.sin(th)).add(FLAPS.pivot);
}

let MAT: CockpitMaterials;
const M = (c, o: any = {}) => {
  const m = MAT.plastic(c);
  Object.assign(m, o);
  return m;
};
const box = (w, h, d, mat, x = 0, y = 0, z = 0, parent) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent?.add(m);
  return m;
};
const cyl = (r1, r2, h, mat, parent, seg = 14) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
  parent?.add(m);
  return m;
};

function taperedWing(span, chord, thick, tip) {
  // half-wing, root at x=0, tip at x=span, trailing edge at +z
  const g = new THREE.BoxGeometry(span, thick, chord);
  g.translate(span / 2, 0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const f = p.getX(i) / span;
    const k = 1 - (1 - tip) * f;
    p.setZ(i, p.getZ(i) * k + (1 - k) * chord * 0.25);
  }
  g.computeVertexNormals();
  return g;
}

export function buildAircraft() {
  MAT = createCockpitMaterials();
  const root = new THREE.Group();
  const ext = new THREE.Group(),
    cockpit = new THREE.Group(),
    rig = new THREE.Group();
  root.add(ext, cockpit, rig);
  const white = M(0xf2f2ee),
    red = M(0xb3202a),
    navy = M(0x1c3358),
    dark = M(0x222428),
    grey = M(0x6c7077),
    glass = M(0x9fc4e0, { transparent: true, opacity: 0.4 });
  const parts: Record<string, any> = {};

  // ================= EXTERIOR =================
  {
    const m = new THREE.Mesh(new RoundedBoxGeometry(1.3, 1.25, 2.3, 4, 0.14), white);
    m.position.set(0, 0.05, 0.2);
    ext.add(m);
  } // cabin
  {
    const m = new THREE.Mesh(new RoundedBoxGeometry(1.05, 0.95, 1.5, 4, 0.2), white);
    m.position.set(0, -0.25, -1.55);
    ext.add(m);
  } // cowl
  const tail = cyl(0.2, 0.6, 3.4, white, ext);
  tail.rotation.x = Math.PI / 2;
  tail.position.set(0, 0.1, 3.05);
  for (const sd of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.12), M(0xb3202a));
    w.rotation.y = (sd * Math.PI) / 2;
    w.position.set(sd * 0.652, -0.3, 0.2);
    ext.add(w);
  }
  const winMat = new THREE.MeshLambertMaterial({ color: 0x1b2a3a }); // window decals: single-sided so they vanish from inside
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.4), winMat);
    w.rotation.y = (s * Math.PI) / 2;
    w.position.set(s * 0.662, 0.35, 0.0);
    ext.add(w);
  }
  {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.5), winMat);
    w.rotation.y = Math.PI;
    w.position.set(0, 0.35, -0.802);
    ext.add(w);
  }
  const strut = (a, b) => {
    const d = b.clone().sub(a),
      m = cyl(0.03, 0.03, d.length(), grey, ext);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  };
  // wings
  const wingMat = white;
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(taperedWing(5.4, 1.6, 0.14, 0.7), wingMat);
    w.position.set(s * 0.1, 0.82, -0.1);
    if (s < 0) w.scale.x = -1;
    ext.add(w);
    const tipc = box(0.06, 0.12, 0.6, s > 0 ? M(0x20d040) : M(0xe02020), s * 5.5, 0.82, -0.05, ext);
    // flap + aileron pivot at trailing edge
    const fl = new THREE.Group();
    fl.position.set(s * 1.6, 0.8, 0.62);
    box(1.5, 0.05, 0.38, white, 0, 0, 0.19, fl);
    ext.add(fl);
    parts['flap' + (s > 0 ? 'R' : 'L')] = fl;
    const ai = new THREE.Group();
    ai.position.set(s * 3.9, 0.8, 0.5);
    box(2.0, 0.05, 0.3, white, 0, 0, 0.15, ai);
    ext.add(ai);
    parts['ail' + (s > 0 ? 'R' : 'L')] = ai;
    strut(new THREE.Vector3(s * 0.66, -0.35, 0.0), new THREE.Vector3(s * 2.4, 0.78, -0.1));
  }
  // tail surfaces
  const fin = box(0.08, 1.15, 1.2, white, 0, 0.9, 4.0, ext);
  fin.rotation.x = -0.25;
  const rud = new THREE.Group();
  rud.position.set(0, 0.95, 4.65);
  box(0.05, 1.0, 0.45, red, 0, 0, 0.22, rud);
  ext.add(rud);
  parts.rudder = rud;
  box(3.4, 0.07, 0.9, white, 0, 0.2, 4.15, ext);
  const elev = new THREE.Group();
  elev.position.set(0, 0.2, 4.6);
  box(3.3, 0.05, 0.42, white, 0, 0, 0.21, elev);
  ext.add(elev);
  parts.elevator = elev;
  // landing gear + wheels
  const wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.16, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const mkWheel = (x, y, z) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.add(new THREE.Mesh(wheelGeo, dark));
    ext.add(g);
    return g;
  };
  parts.wheelN = mkWheel(0, -0.95, -1.0);
  parts.wheelL = mkWheel(-1.15, -0.95, 0.25);
  parts.wheelR = mkWheel(1.15, -0.95, 0.25);
  const nstrut = box(0.07, 0.8, 0.07, grey, 0, -0.62, -1.0, ext);
  for (const s of [-1, 1]) {
    const l = box(0.06, 0.07, 1.0, grey, s * 0.9, -0.62, 0.25, ext);
    l.rotation.z = s * 0.35;
    l.position.x = s * 0.95;
    l.position.y = -0.55;
  }
  // propeller
  const prop = new THREE.Group();
  prop.position.set(0, -0.18, -2.35);
  ext.add(prop);
  parts.prop = prop;
  const spin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.35, 14), M(0xd0d0d0));
  spin.rotation.x = -Math.PI / 2;
  spin.position.z = -0.1;
  prop.add(spin);
  const blades = new THREE.Group();
  prop.add(blades);
  parts.blades = blades;
  box(0.1, 1.9, 0.025, dark, 0, 0, 0, blades);
  const blur = new THREE.Mesh(
    new THREE.CircleGeometry(0.95, 32),
    new THREE.MeshBasicMaterial({
      color: 0x555555,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  prop.add(blur);
  parts.blur = blur;
  // lights
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  strobe.position.set(0, 1.55, 4.3);
  ext.add(strobe);
  parts.strobe = strobe;
  const landing = new THREE.SpotLight(0xfff4dd, 0, 700, 0.22, 0.6, 1.0);
  landing.position.set(0, -0.3, -2);
  landing.target.position.set(0, -4, -80);
  ext.add(landing, landing.target);
  parts.landing = landing;
  // simple exterior-only pilot (visible in chase view)
  parts.extPilot = box(0.35, 0.6, 0.3, M(0x39414f), EYE.x, 0.1, 0.1, ext);

  // ================= COCKPIT =================
  const trim = M(0x4a4e56),
    trimL = M(0x5d626b),
    seatM = MAT.leather,
    liner = M(0x8a8f98),
    carpet = MAT.carpet,
    chrome = MAT.chrome,
    black = MAT.plastic(0x111214, 0.5),
    redM = M(0xe02020);
  const rbox = (w, h, d, r, mat, x, y, z, parent = cockpit) => {
    const m = new THREE.Mesh(
      new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)),
      mat,
    );
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const placard = (text, w, h, x, y, z, ry = 0, rx = 0, fs = 44) => {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = Math.round((256 * h) / w);
    const g = cv.getContext('2d');
    g.fillStyle = '#16181c';
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#e8e8e8';
    g.font = `bold ${fs}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, cv.width / 2, cv.height / 2);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    cockpit.add(m);
    return m;
  };

  // floor, walls, roof
  box(1.34, 0.04, 2.5, carpet, 0, -0.745, 0.0, cockpit);
  for (const s of [-1, 1]) {
    rbox(0.05, 0.76, 1.8, 0.02, liner, s * 0.675, -0.37, 0.2).userData.noShadow = true; // door panel
    rbox(0.07, 0.07, 1.8, 0.03, trimL, s * 0.67, 0.0, 0.2); // window sill
    rbox(0.06, 0.12, 1.8, 0.03, liner, s * 0.675, 0.74, 0.2).userData.noShadow = true; // upper rail
    rbox(0.09, 0.2, 0.5, 0.04, trim, s * 0.64, -0.12, 0.45); // armrest
    const ap = rbox(0.06, 0.82, 0.07, 0.025, liner, s * 0.655, 0.37, -0.72);
    ap.rotation.x = 0.28; // raked A-pillar
    rbox(0.06, 0.8, 0.12, 0.03, liner, s * 0.675, 0.38, 1.08); // B-pillar
    const hd = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.09, 4, 8), chrome);
    hd.rotation.x = Math.PI / 2;
    hd.position.set(s * 0.64, -0.2, 0.0);
    cockpit.add(hd); // door handle
  }
  rbox(1.38, 0.05, 1.9, 0.02, MAT.headliner, 0, 0.785, 0.3).userData.noShadow = true; // headliner
  rbox(1.38, 0.8, 0.05, 0.02, liner, 0, 0.0, 1.2).userData.noShadow = true; // rear bulkhead
  rbox(1.36, 0.05, 0.06, 0.02, liner, 0, 0.745, -0.78).userData.noShadow = true; // windshield top bar
  // seats (pilot + co-pilot): cushion, back, headrest, seat-belt strap
  for (const x of [-0.38, 0.47]) {
    rbox(0.4, 0.1, 0.46, 0.04, seatM, x, -0.55, 0.45);
    rbox(0.4, 0.58, 0.1, 0.045, seatM, x, -0.24, 0.72).rotation.x = -0.1;
    rbox(0.2, 0.14, 0.08, 0.04, seatM, x, 0.12, 0.76);
    rbox(0.06, 0.4, 0.015, 0.006, M(0x1a1a1a), x + 0.12, -0.2, 0.668).rotation.z = -0.4;
  }
  // instrument panel: slab, lower fascia, glareshield, compass
  rbox(1.38, 0.69, 0.06, 0.02, trimL, 0, 0.045, -0.82);
  rbox(1.38, 0.45, 0.23, 0.03, trim, 0, -0.525, -0.735);
  rbox(1.34, 0.03, 0.07, 0.014, black, 0, 0.403, -0.835);
  {
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.035, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0x222222));
    c.position.set(-0.35, 0.41, -0.8);
    cockpit.add(c);
    const b = cyl(0.04, 0.04, 0.012, chrome, cockpit, 18);
    b.position.set(-0.35, 0.405, -0.8);
  }
  rbox(0.07, 0.7, 0.02, 0.01, black, -0.62, 0.045, -0.783).visible = false;
  // centre pedestal (clear of the dash so nothing intersects)
  rbox(0.4, 0.33, 0.92, 0.05, trim, 0.06, -0.585, -0.16);
  box(0.4, 0.006, 0.92, black, 0.06, -0.419, -0.16, cockpit).visible = false;
  // --- two-handed yoke ---
  const yoke = new THREE.Group();
  yoke.position.set(YOKE.cx, YOKE.cy, YOKE.z0);
  cockpit.add(yoke);
  parts.yoke = yoke;
  const wheel = new THREE.Group();
  yoke.add(wheel);
  parts.yokeWheel = wheel;
  const yokeM = MAT.yokeLeather,
    gripM = MAT.yokeLeather;
  rbox(0.1, 0.075, 0.07, 0.025, yokeM, 0, 0, 0, wheel); // hub
  {
    const e = cyl(0.026, 0.026, 0.006, chrome, wheel, 20);
    e.rotation.x = Math.PI / 2;
    e.position.z = 0.037;
  } // emblem disc
  for (const sx of [-1, 1]) {
    const pts = [
      [0.045, -0.012],
      [0.1, -0.03],
      [0.155, -0.012],
      [0.185, 0.03],
      [0.19, 0.075],
    ].map(([x, y]) => new THREE.Vector3(x * sx, y, 0));
    wheel.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0115, 10), yokeM));
    const g = new THREE.Mesh(new THREE.CapsuleGeometry(0.021, 0.075, 6, 14), gripM);
    g.position.set(sx * YOKE.gripX, YOKE.gripY + 0.02, 0);
    wheel.add(g);
    rbox(0.044, 0.016, 0.044, 0.006, yokeM, sx * YOKE.gripX, YOKE.gripY + 0.082, 0, wheel); // grip cap
  }
  {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.01, 10), redM);
    b.rotation.x = Math.PI / 2;
    b.position.set(-YOKE.gripX + 0.005, YOKE.gripY + 0.055, 0.03);
    wheel.add(b);
  } // PTT
  {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.01, 10), chrome);
    b.rotation.x = Math.PI / 2;
    b.position.set(YOKE.gripX - 0.005, YOKE.gripY + 0.055, 0.03);
    wheel.add(b);
  } // trim/AP disc
  const colSleeve = cyl(0.034, 0.034, 0.08, M(0x24262a), cockpit, 18);
  colSleeve.rotation.x = Math.PI / 2;
  colSleeve.position.set(YOKE.cx, YOKE.cy, YOKE.columnZ + 0.04);
  const colPlate = cyl(0.07, 0.07, 0.01, trim, cockpit, 24);
  colPlate.rotation.x = Math.PI / 2;
  colPlate.position.set(YOKE.cx, YOKE.cy, YOKE.columnZ + 0.005);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 1, 14).rotateX(Math.PI / 2), M(0x4b4f57));
  cockpit.add(col);
  parts.yokeColumn = col;
  // --- throttle: push-pull knob coming out of the lower fascia ---
  const FASCIA_Z = -0.62;
  const thr = new THREE.Group();
  cockpit.add(thr);
  parts.throttle = thr;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1, 10), chrome);
  shaft.rotation.x = Math.PI / 2;
  thr.add(shaft);
  parts.thrShaft = shaft;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), black);
  knob.scale.set(1, 1, 0.8);
  thr.add(knob);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.005, 8, 24), redM);
  ring.position.z = 0.0;
  thr.add(ring);
  {
    const bz = cyl(0.026, 0.026, 0.012, chrome, cockpit, 16);
    bz.rotation.x = Math.PI / 2;
    bz.position.set(THROTTLE.x, THROTTLE.y, FASCIA_Z + 0.004);
  }
  placard('THROTTLE', 0.1, 0.028, THROTTLE.x, THROTTLE.y + 0.07, FASCIA_Z + 0.002, 0, 0, 40);
  // --- flap lever on the pedestal with its slot + angle scale ---
  const fl = new THREE.Group();
  fl.position.copy(FLAPS.pivot);
  cockpit.add(fl);
  parts.flapLever = fl;
  const lev = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, FLAPS.len, 10), redM);
  lev.position.y = FLAPS.len / 2;
  fl.add(lev);
  const handle = rbox(0.045, 0.05, 0.05, 0.02, redM, 0, FLAPS.len + 0.02, 0, fl);
  const slotLen = 2 * FLAPS.len * Math.sin(FLAPS.angUp) + 0.05;
  rbox(0.05, 0.012, slotLen + 0.04, 0.005, black, FLAPS.pivot.x, FLAPS.pivot.y - 0.004, FLAPS.pivot.z, cockpit); // slotted gate
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.025, 14), chrome);
  hub.position.set(FLAPS.pivot.x, FLAPS.pivot.y + 0.002, FLAPS.pivot.z);
  cockpit.add(hub);
  // angle scale lying on the pedestal, left of the slot, graduations aligned with the lever tip at each notch
  const plateCv = document.createElement('canvas');
  plateCv.width = 160;
  plateCv.height = 512;
  const plateTex = new THREE.CanvasTexture(plateCv);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  const PLATE_LEN = 0.34,
    tipZ = (n) => FLAPS.len * Math.sin(FLAPS.angUp - FLAPS.angStep * n);
  parts.drawPlate = (sel) => {
    const g = plateCv.getContext('2d');
    g.fillStyle = '#14171b';
    g.fillRect(0, 0, 160, 512);
    g.strokeStyle = '#555';
    g.lineWidth = 4;
    g.strokeRect(2, 2, 156, 508);
    g.fillStyle = '#ddd';
    g.font = 'bold 28px system-ui, sans-serif';
    g.textAlign = 'center';
    g.save();
    g.translate(26, 256);
    g.rotate(-Math.PI / 2);
    g.fillText('FLAPS', 0, 0);
    g.restore();
    ['UP', '10°', '20°', '30°'].forEach((t, n) => {
      const v = 256 + (tipZ(n) / PLATE_LEN) * 512;
      const on = n === sel;
      g.fillStyle = on ? '#ffd23a' : '#cfd3da';
      g.fillRect(74, v - 2, 40, on ? 6 : 3);
      g.font = `bold ${on ? 38 : 32}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t, 130, v);
    });
    plateTex.needsUpdate = true;
  };
  parts.drawPlate(0);
  parts.plateSel = 0;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.1, PLATE_LEN), new THREE.MeshBasicMaterial({ map: plateTex }));
  plate.rotation.x = -Math.PI / 2;
  plate.position.set(FLAPS.pivot.x - 0.085, FLAPS.pivot.y + 0.001, FLAPS.pivot.z);
  cockpit.add(plate);
  // --- trim wheel on the pedestal's pilot-side face ---
  const tw = new THREE.Group();
  tw.position.set(-0.14, -0.5, 0.0);
  cockpit.add(tw);
  parts.trimWheel = tw;
  {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 24), black);
    w.rotation.z = Math.PI / 2;
    tw.add(w);
    for (let i = 0; i < 8; i++) {
      const nub = box(0.034, 0.012, 0.012, chrome, 0, 0, 0, tw);
      nub.position.set(0, Math.cos((i * Math.PI) / 4) * 0.055, Math.sin((i * Math.PI) / 4) * 0.055);
      nub.rotation.x = (i * Math.PI) / 4;
    }
    box(0.034, 0.008, 0.045, redM, 0, 0.0, 0.0, tw);
  }
  placard('TRIM', 0.07, 0.025, -0.1405, -0.425, 0.0, -Math.PI / 2, 0, 40);
  // --- rudder pedals ---
  parts.pedals = [];
  for (const x of [-0.5, -0.22]) {
    const p = new THREE.Group();
    p.position.set(x, -0.69, -0.52);
    cockpit.add(p);
    const pl = rbox(0.1, 0.13, 0.02, 0.01, chrome, 0, 0.0, 0, p);
    pl.rotation.x = -0.5;
    const arm = cyl(0.01, 0.01, 0.2, grey, p);
    arm.rotation.x = 1.0;
    arm.position.set(0, -0.05, 0.08);
    parts.pedals.push(p);
  }
  // --- small switch row + placards under the buttons ---
  for (let i = 0; i < 8; i++) {
    const sw = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.012, 3, 6), chrome);
    sw.position.set(-0.52 + i * 0.155, -0.01, -0.775);
    sw.rotation.x = 0.3;
    cockpit.add(sw);
  }
  rbox(1.3, 0.085, 0.012, 0.005, black, 0, 0.055, -0.787); // recessed button strip
  // ================= REALISM DETAILS =================
  // glass: windshield + side windows (reflect the sky through scene.environment)
  {
    const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.34, 0.43), MAT.glass);
    ws.position.set(0, 0.6, -0.72);
    ws.rotation.x = 0.559;
    ws.renderOrder = 5;
    cockpit.add(ws);
    for (const sd of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.7), MAT.glass);
      w.rotation.y = (sd * Math.PI) / 2;
      w.position.set(sd * 0.69, 0.4, 0.15);
      w.renderOrder = 5;
      cockpit.add(w);
      // window seal + latch
      rbox(0.02, 0.025, 1.7, 0.01, MAT.rubber, sd * 0.688, 0.045, 0.15);
      rbox(0.04, 0.03, 0.08, 0.01, chrome, sd * 0.66, 0.06, 0.0);
      // air vent
      const v = cyl(0.035, 0.035, 0.014, black, cockpit, 24);
      v.rotation.z = Math.PI / 2;
      v.position.set(sd * 0.652, -0.02, -0.62);
      const vg = cyl(0.026, 0.026, 0.004, MAT.steel, cockpit, 24);
      vg.rotation.z = Math.PI / 2;
      vg.position.set(sd * 0.646, -0.02, -0.62);
    }
    // glareshield rubber pad + sun-visor rails
    rbox(1.3, 0.012, 0.09, 0.005, MAT.rubber, 0, 0.42, -0.82);
  }
  // overhead console with a row of switches and breakers
  {
    rbox(0.6, 0.05, 0.3, 0.02, trim, 0.0, 0.745, -0.45);
    for (let i = 0; i < 8; i++) {
      const x = -0.24 + i * 0.07;
      const sw = rbox(0.016, 0.016, 0.03, 0.006, chrome, x, 0.712, -0.5);
      sw.rotation.x = i % 3 === 0 ? 0.5 : -0.5;
      rbox(0.04, 0.004, 0.012, 0.002, black, x, 0.717, -0.465);
    }
    const lamp = cyl(0.02, 0.025, 0.02, MAT.steel, cockpit, 20);
    lamp.position.set(0.0, 0.715, -0.38);
  }
  // avionics stack (COM / NAV / transponder) with lit displays
  {
    const unit = (label, val, y) => {
      rbox(0.3, 0.068, 0.03, 0.006, MAT.plastic(0x15171a, 0.4), 0.4, y, -0.795);
      const cv = document.createElement('canvas');
      cv.width = 300;
      cv.height = 68;
      const g = cv.getContext('2d')!;
      g.fillStyle = '#060a06';
      g.fillRect(0, 0, 300, 68);
      g.fillStyle = '#7dff9a';
      g.font = 'bold 30px ui-monospace, monospace';
      g.fillText(val, 14, 36);
      g.fillStyle = '#9aa';
      g.font = 'bold 13px system-ui, sans-serif';
      g.fillText(label, 14, 58);
      g.fillStyle = '#ffb347';
      g.fillText('STBY 121.50', 180, 58);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.043), new THREE.MeshBasicMaterial({ map: t }));
      d.position.set(0.36, y, -0.778);
      cockpit.add(d);
      for (const kx of [0.51, 0.545]) {
        const k = cyl(0.011, 0.011, 0.016, chrome, cockpit, 14);
        k.rotation.x = Math.PI / 2;
        k.position.set(kx - 0.02, y, -0.775);
      }
    };
    unit('COM1', '118.300', -0.085);
    unit('NAV1', '110.300', -0.16);
    unit('XPDR', '  1200  ', -0.235);
  }
  // circuit-breaker strip + magneto key
  {
    for (let i = 0; i < 14; i++) {
      const b = cyl(0.008, 0.008, 0.014, i % 5 === 0 ? redM : MAT.plastic(0xdddddd, 0.4), cockpit, 10);
      b.rotation.x = Math.PI / 2;
      b.position.set(-0.62 + i * 0.026, -0.27, -0.783);
    }
    const key = rbox(0.03, 0.03, 0.02, 0.008, chrome, -0.6, -0.2, -0.78);
    key.rotation.z = 0.5;
  }
  // instrument glass (reflection overlay across the gauge area)
  {
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.38), MAT.instrumentGlass);
    gl.position.set(-0.02, 0.24, PANEL_Z + 0.03);
    gl.renderOrder = 6;
    cockpit.add(gl);
  }
  // panel group for instruments (filled by instruments.js)
  const panel = new THREE.Group();
  panel.position.z = PANEL_Z;
  cockpit.add(panel);

  // ================= HANDS =================
  const skin = M(0x1b1c1f),
    cuff = M(0x3a3d44);
  function makeHand(left) {
    const h = new THREE.Group();
    const inner = new THREE.Group();
    h.add(inner);
    const palm = rbox(0.085, 0.034, 0.09, 0.014, skin, 0, 0, 0, inner);
    const wrist = rbox(0.06, 0.04, 0.05, 0.015, cuff, 0, 0, 0.07, inner);
    const fingers = [];
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Group();
      f.position.set(-0.03 + i * 0.02, 0, -0.045);
      const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.03, 3, 8), skin);
      a.rotation.x = Math.PI / 2;
      a.position.z = -0.02;
      f.add(a);
      const f2 = new THREE.Group();
      f2.position.z = -0.04;
      f.add(f2);
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.024, 3, 8), skin);
      b.rotation.x = Math.PI / 2;
      b.position.z = -0.017;
      f2.add(b);
      inner.add(f);
      fingers.push([f, f2]);
    }
    const th = new THREE.Group();
    th.position.set(0.045, 0, -0.01);
    const tb = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.035, 3, 8), skin);
    tb.rotation.x = Math.PI / 2;
    tb.position.z = -0.025;
    th.add(tb);
    inner.add(th);
    inner.scale.x = left ? -1 : 1;
    h.userData = { fingers, th, inner };
    h.userData.curl = (c, thumbC = c) => {
      for (const [a, b] of fingers) {
        a.rotation.x = -c * 1.2;
        b.rotation.x = -c * 1.1;
      }
      th.rotation.y = -thumbC * 0.7 * (left ? -1 : 1);
      th.rotation.x = -thumbC * 0.3;
    };
    h.userData.curl(0.15);
    cockpit.add(h);
    return h;
  }
  const hands = { left: makeHand(true), right: makeHand(false) };

  // ================= ANIMATION =================
  function animate(flight, ctl, view, t, dt) {
    const c = flight.ctl;
    yoke.position.z = YOKE.z0 + ctl.yokePitch * YOKE.travel;
    wheel.rotation.z = -ctl.yokeRoll * YOKE.rollMax;
    {
      const z0 = YOKE.columnZ + 0.02,
        z1 = yoke.position.z - 0.035,
        L = z1 - z0;
      col.scale.z = Math.max(0.01, L);
      col.position.set(YOKE.cx, YOKE.cy, z0 + L / 2);
    }
    throttleGrip(c.thr, thr.position);
    {
      const L = thr.position.z - FASCIA_Z;
      shaft.scale.y = Math.max(0.001, L);
      shaft.position.z = -L / 2;
    }
    fl.rotation.x = FLAPS.angUp - FLAPS.angStep * ctl.flapLever;
    if (parts.plateSel !== c.flaps) {
      parts.plateSel = c.flaps;
      parts.drawPlate(c.flaps);
    }
    tw.rotation.x = c.trim * 3;
    parts.pedals[1].position.z = -0.52 - c.rud * 0.04;
    parts.pedals[0].position.z = -0.52 + c.rud * 0.04;
    parts.elevator.rotation.x = -ctl.yokePitch * 0.4 - c.trim * 0.12;
    parts.ailR.rotation.x = ctl.yokeRoll * 0.4;
    parts.ailL.rotation.x = -ctl.yokeRoll * 0.4;
    const fa = THREE.MathUtils.degToRad(flight.flapDeg);
    parts.flapL.rotation.x = parts.flapR.rotation.x = fa;
    parts.rudder.rotation.y = -c.rud * 0.4;
    const rpm = flight.rpm;
    parts.blades.rotation.z += rpm * 0.10472 * dt * (rpm > 900 ? 0.04 : 1);
    parts.blur.material.opacity = THREE.MathUtils.clamp((rpm - 1100) / 1500, 0, 0.07);
    parts.blades.visible = rpm < 1500;
    parts.strobe.visible = t % 1.4 < 0.1;
    parts.landing.intensity = ctl.lights ? 600 : 0;
    parts.extPilot.visible = view === 'chase';
  }
  // shadows: everything in the cockpit casts / receives; the cabin shell and trim panels only receive
  root.traverse((o: any) => {
    if (!o.isMesh || o.material.transparent || o.material.blending === THREE.AdditiveBlending) return;
    o.receiveShadow = true;
    o.castShadow = !o.userData.noShadow;
  });
  ext.children[0].castShadow = false; // cabin shell must not shade its own interior

  return { root, ext, cockpit, rig, parts, panel, hands, animate };
}
