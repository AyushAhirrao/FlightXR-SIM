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
    base: [0.241, -0.361, 0.059],
    stow: [0.077, -0.438, -0.101],
    read: [0.13, -0.12, -0.39],
    readDesk: [0.1, -0.05, -0.32],
    swing: 0.117,
    link: 0.312,
    elbow: [0.43, -0.91, 0.29],
  },
  // on the rail under the side window
  a320: {
    base: [0.656, -0.213, -0.597],
    stow: [0.478, -0.174, -0.438],
    read: [0.27, -0.12, -0.41],
    readDesk: [0.2, -0.06, -0.33],
    swing: 0.004,
    link: 0.265,
    elbow: [-0.085, -0.945, -0.309],
  },
  // on the canopy sill, ahead of the throttles
  f22: {
    base: [0.438, -0.246, -0.592],
    stow: [0.328, -0.125, -0.355],
    read: [0.2, -0.12, -0.42],
    readDesk: [0.17, -0.06, -0.32],
    swing: 0.009,
    link: 0.205,
    elbow: [-0.072, -0.653, -0.154],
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
