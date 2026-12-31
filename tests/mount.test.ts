import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { along, elbow, JOINT, MOUNTS, TABLET } from '../src/cockpit/mount';

type V = [number, number, number];
/** Space the controls and the hands on them need, from the eye, tablet side positive x: box centre, half size. */
const KEEP: Record<string, [string, V, V][]> = {
  c172: [
    ['yoke in all positions, with hands', [-0.005, -0.43, -0.375], [0.185, 0.145, 0.085]],
    ['panel', [0, -0.4, -0.76], [0.5, 0.4, 0.07]],
  ],
  a320: [
    ['side stick with a hand on it', [0.4, -0.42, -0.37], [0.09, 0.115, 0.1]],
    ['panel and glareshield', [0, -0.4, -0.72], [0.45, 0.35, 0.12]],
  ],
  f22: [
    ['throttles or stick with a hand', [0.315, -0.43, -0.29], [0.06, 0.1, 0.13]],
    ['panel', [0, -0.5, -0.68], [0.36, 0.3, 0.1]],
  ],
};
const WALL = { c172: 0.27, a320: 0.75, f22: 0.46 };

describe('tablet arm', () => {
  for (const [kind, m] of Object.entries(MOUNTS))
    for (const [name, read] of [
      ['headset', m.read],
      ['screen', m.readDesk],
    ] as [string, V][])
      it(`${kind}, ${name}: clear of the controls while it moves`, () => {
        const pose = (p: V) => {
          const v = new THREE.Vector3(...p);
          return {
            v,
            q: new THREE.Quaternion().setFromRotationMatrix(
              new THREE.Matrix4().lookAt(new THREE.Vector3(), v, new THREE.Vector3(0, 1, 0)),
            ),
          };
        };
        const a = pose(m.stow),
          b = pose(read),
          base = new THREE.Vector3(...m.base);
        /** An arm between the eye and the screen hides what is on it. */
        const hides = (p: THREE.Vector3, pos: THREE.Vector3, q: THREE.Quaternion) => {
          const l = p.clone().sub(pos).applyQuaternion(q.clone().invert()),
            eye = pos.clone().negate().applyQuaternion(q.clone().invert());
          if (l.z < -0.008) return false;
          const t = eye.z / (eye.z - l.z),
            hit = eye.clone().lerp(l, t);
          return l.z >= eye.z || (Math.abs(hit.x) < TABLET * 0.53 && Math.abs(hit.y) < TABLET * 0.37);
        };
        const check = (p: THREE.Vector3, what: string, r: number, k: number) => {
          for (const [n, c, h] of KEEP[kind])
            expect(
              Math.abs(p.x - c[0]) < h[0] + r && Math.abs(p.y - c[1]) < h[1] + r && Math.abs(p.z - c[2]) < h[2] + r,
              `${what} in ${n} at ${k}: ${p.toArray().map((x) => x.toFixed(2))}`,
            ).toBe(false);
          expect(p.x, `${what} through the wall at ${k}`).toBeLessThan(WALL[kind as 'c172']);
        };
        for (let k = 0; k <= 1.001; k += 0.1) {
          const pos = along(a.v, b.v, k, m.swing, new THREE.Vector3()),
            q = a.q.clone().slerp(b.q, k),
            at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(pos),
            end = at(0, 0, -JOINT),
            knee = elbow(base, end, m.link, new THREE.Vector3(...m.elbow));
          expect(base.distanceTo(end), `reach at ${k}`).toBeLessThan(m.link * 1.99);
          for (let t = 0; t <= 1; t += 0.1) {
            for (const p of [base.clone().lerp(knee, t), knee.clone().lerp(end, t)]) {
              check(p, 'arm', 0.012, k);
              expect(
                hides(p, pos, q),
                `arm in front of the screen at ${k}, ${p.toArray().map((x) => x.toFixed(2))}`,
              ).toBe(false);
            }
          }
          for (const x of [-0.5, -0.25, 0, 0.25, 0.5])
            for (const y of [-0.34, 0, 0.34]) check(at(x * TABLET, y * TABLET, 0), 'tablet', 0.004, k);
        }
      });
});
