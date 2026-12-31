// Cockpit geometry shared by the meshes, the instruments and the input code.
// The panel layout was measured from a head-on photograph of a Cessna 172SP: a 3-1/8 in gauge spans 78 px there,
// so one pixel is 1.02 mm. px()/py() convert photo pixels to metres in the aircraft frame.
import * as THREE from 'three';

export const PX = 0.00102;
export const px = (x: number) => (x - 512) * PX;
export const py = (y: number) => 0.215 - (y - 120) * PX;

export const EYE = new THREE.Vector3(-0.235, 0.37, -0.05);
export const PANEL_Z = -0.78;
export const SUB_Z = -0.755; // black lower panel sits slightly closer

/** Control wheel: turns about the column (roll) and slides along it (pitch). */
export const YOKE = {
  cx: px(287),
  cy: py(408),
  z0: -0.475,
  travel: 0.085,
  rollMax: 1.2,
  gripX: 0.137,
  gripY: 0.045,
  columnZ: PANEL_Z,
};
/** Sit on the left (captain) or right (co-pilot) side: moves the active control wheel and the eye point. */
export function setSeat(right: boolean, eye: THREE.Vector3) {
  YOKE.cx = right ? -px(287) - 0.005 : px(287);
  eye.set(right ? -EYE.x : EYE.x, EYE.y, EYE.z);
}
export const THROTTLE = { x: px(525), y: py(512), zIdle: -0.635, zFull: -0.725 };
export const MIXTURE = { x: px(583), y: py(516), zLean: -0.645, zRich: -0.725 };
export const FLAPS = { x: px(655), y0: py(492), step: 0.021, z: -0.7 };
export const TRIM = { x: px(465), y: -0.31, z: -0.63, r: 0.062 };

export type ControlId = 'yoke' | 'throttle' | 'mixture' | 'flaps' | 'trim' | 'gear' | 'spoiler';

export function yokeGrip(side: 'left' | 'right', roll: number, pitch: number, out = new THREE.Vector3()) {
  const x = side === 'left' ? -YOKE.gripX : YOKE.gripX,
    a = -roll * YOKE.rollMax,
    c = Math.cos(a),
    s = Math.sin(a);
  return out.set(YOKE.cx + x * c - YOKE.gripY * s, YOKE.cy + x * s + YOKE.gripY * c, YOKE.z0 + pitch * YOKE.travel);
}
export const throttleGrip = (t: number, out = new THREE.Vector3()) =>
  out.set(THROTTLE.x, THROTTLE.y, THREE.MathUtils.lerp(THROTTLE.zIdle, THROTTLE.zFull, t));
export const mixtureGrip = (m: number, out = new THREE.Vector3()) =>
  out.set(MIXTURE.x, MIXTURE.y, THREE.MathUtils.lerp(MIXTURE.zLean, MIXTURE.zRich, m));
export const flapsGrip = (notch: number, out = new THREE.Vector3()) =>
  out.set(FLAPS.x, FLAPS.y0 - notch * FLAPS.step, FLAPS.z + 0.03);
export const trimGrip = (out = new THREE.Vector3()) => out.set(TRIM.x, TRIM.y, TRIM.z + TRIM.r);

// ---------- F-22: positions relative to the pilot's eye, from published descriptions of the cockpit ----------
/** Pilot's eye in the aircraft frame (4.42 m behind the nose). */
export const JET_EYE = new THREE.Vector3(0, 0.9, -6.28);
export const JET = {
  /** 1 = stick right and throttles left as built, -1 = swapped */
  side: 1,
  stick: new THREE.Vector3(0.315, -0.52, -0.31), // pivot on the right console
  stickLen: 0.095,
  stickTilt: 0.21,
  throttle: { x: -0.315, y: -0.425, zIdle: -0.2, zFull: -0.36 },
  gear: { x: -0.345, yUp: -0.32, yDown: -0.375, z: -0.565 },
};
const _side = new THREE.Vector3();
export function stickGrip(roll: number, pitch: number, out = new THREE.Vector3()) {
  const l = JET.stickLen,
    a = JET.stickTilt;
  return out
    .set(Math.sin(roll * a) * l, Math.cos(roll * a) * Math.cos(pitch * a) * l, Math.sin(pitch * a) * l)
    .add(_side.set(JET.stick.x * JET.side, JET.stick.y, JET.stick.z))
    .add(JET_EYE);
}
export const jetThrottleGrip = (t: number, out = new THREE.Vector3()) =>
  out
    .set(JET.throttle.x * JET.side, JET.throttle.y, THREE.MathUtils.lerp(JET.throttle.zIdle, JET.throttle.zFull, t))
    .add(JET_EYE);
/** k: 0 = handle up, 1 = handle down */
export const gearGrip = (k: number, out = new THREE.Vector3()) =>
  out.set(JET.gear.x, THREE.MathUtils.lerp(JET.gear.yUp, JET.gear.yDown, k), JET.gear.z + 0.03).add(JET_EYE);

// ---------- A320 flight deck: positions relative to a point between the pilots at eye height ----------
export const DECK = new THREE.Vector3(0, 0.78, -13.4); // 3.0 m behind the nose
export const LINER = {
  /** -1 = captain (left seat, left-hand stick), 1 = first officer */
  side: -1,
  seatX: 0.53,
  stick: { x: 0.93, y: -0.5, z: -0.37 },
  thrust: { y: -0.535, z: -0.2, len: 0.135, idle: -0.32, full: 0.72 },
  flaps: { x: 0.17, y: -0.455, z: -0.07, step: 0.027 },
  spoiler: { x: -0.17, y: -0.455, z: -0.07, travel: 0.108 },
  /** the lever slides along the panel, which leans back */
  gear: { x: 0.205, yUp: -0.474, yDown: -0.546, zUp: -0.7345, zDown: -0.7208, lean: -0.19 },
};
export const deckEye = (out: THREE.Vector3) => out.set(LINER.side * LINER.seatX, 0, 0).add(DECK);
export function deckStickGrip(roll: number, pitch: number, out = new THREE.Vector3()) {
  const l = JET.stickLen,
    a = JET.stickTilt,
    s = LINER.stick;
  return out
    .set(
      LINER.side * s.x + Math.sin(roll * a) * l,
      s.y + Math.cos(roll * a) * Math.cos(pitch * a) * l,
      s.z + Math.sin(pitch * a) * l,
    )
    .add(DECK);
}
/** Angle of the thrust levers: 0-1 forward, reverse further back. */
export const thrustAngle = (t: number, rev: number) =>
  THREE.MathUtils.lerp(LINER.thrust.idle, LINER.thrust.full, t) - rev * 0.35;
export function thrustGrip(t: number, rev: number, out = new THREE.Vector3()) {
  const a = thrustAngle(t, rev),
    l = LINER.thrust;
  return out.set(0, l.y + Math.cos(a) * l.len, l.z - Math.sin(a) * l.len).add(DECK);
}
export const deckFlapsGrip = (n: number, out = new THREE.Vector3()) =>
  out.set(LINER.flaps.x, LINER.flaps.y, LINER.flaps.z + n * LINER.flaps.step).add(DECK);
export const spoilerGrip = (k: number, out = new THREE.Vector3()) =>
  out.set(LINER.spoiler.x, LINER.spoiler.y, LINER.spoiler.z + k * LINER.spoiler.travel).add(DECK);
export const deckGearGrip = (k: number, out = new THREE.Vector3()) =>
  out
    .set(
      LINER.gear.x,
      THREE.MathUtils.lerp(LINER.gear.yUp, LINER.gear.yDown, k),
      THREE.MathUtils.lerp(LINER.gear.zUp, LINER.gear.zDown, k) + 0.03,
    )
    .add(DECK);
