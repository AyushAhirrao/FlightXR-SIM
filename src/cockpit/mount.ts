// Where the tablet and its arm are in each cockpit. The arm is clamped to the side of the cabin and its elbow folds away
// from the controls: tests/mount.test.ts checks that it stays clear of yoke, stick, levers and the panel.
import * as THREE from 'three';
import type { CraftId } from '../sim/route';

export interface Mount {
  /** clamp, holder and reading position of the tablet, from the pilot's eye; x is towards the nearer wall */
  base: [number, number, number];
  stow: [number, number, number];
  read: [number, number, number];
  readDesk: [number, number, number];
  /** how much it turns towards the pilot, 0 parallel to the panel .. 1 square to the line of sight: holder, reading */
  turn: [number, number];
  /** how far the tablet swings back on its way, around hands on the controls */
  swing: number;
  /** length of each of the two links, m */
  link: number;
  /** where the elbow points */
  elbow: [number, number, number];
}
export const MOUNTS: Record<CraftId, Mount> = {
  // clamped to the door beside the seat; the holder is over the outer knee and the arm comes up from below
  c172: {
    base: [0.246, -0.383, 0.055],
    stow: [0.09, -0.428, -0.089],
    read: [0.125, -0.12, -0.388],
    readDesk: [0.095, -0.049, -0.319],
    turn: [1, 0.55],
    swing: 0.116,
    link: 0.32,
    elbow: [0.426, -0.864, 0.469],
  },
  // on the rail under the side window
  a320: {
    base: [0.642, -0.23, -0.607],
    stow: [0.471, -0.169, -0.435],
    read: [0.271, -0.124, -0.408],
    readDesk: [0.191, -0.056, -0.323],
    turn: [0.6, 0.55],
    swing: 0,
    link: 0.278,
    elbow: [-0.012, -0.714, -0.241],
  },
  // on the canopy sill, ahead of the throttles
  f22: {
    base: [0.413, -0.26, -0.496],
    stow: [0.286, -0.155, -0.37],
    read: [0.188, -0.1, -0.434],
    readDesk: [0.164, -0.068, -0.322],
    turn: [0.55, 0.55],
    swing: 0,
    link: 0.186,
    elbow: [-0.386, -0.456, 0.029],
  },
};
/** Screen width, m: a large tablet, big enough to read at arm's length. */
export const TABLET = 0.272;
/** Ball joint behind the tablet's face. */
export const JOINT = 0.031;

/** Elbow position between the clamp `a` and the tablet joint `end`. */
export function elbow(a: THREE.Vector3, end: THREE.Vector3, link: number, side: THREE.Vector3) {
  const d = end.clone().sub(a),
    len = Math.min(d.length(), link * 1.99),
    h = Math.sqrt(Math.max(0, link * link - (len * len) / 4)),
    out = side
      .clone()
      .addScaledVector(d, -side.dot(d) / d.lengthSq())
      .normalize();
  return a.clone().addScaledVector(d, 0.5).addScaledVector(out, h);
}

/** Tablet position between holder (k = 0) and reading position (1). */
export const along = (stow: THREE.Vector3, read: THREE.Vector3, k: number, swing: number, out: THREE.Vector3) => {
  out.lerpVectors(stow, read, k).z += Math.sin(Math.PI * k) * swing;
  return out;
};

/** Attitude at a place seen from the eye: upright edges, never tilted sideways. */
export function facing(p: THREE.Vector3, turn: number, out = new THREE.Quaternion()) {
  const yaw = Math.atan2(-p.x, -p.z) * turn,
    // tipped back to look up at the pilot
    pitch = Math.atan2(p.y, Math.hypot(p.x, p.z)) * (turn < 1 ? 0.85 : 1);
  return out.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
}
