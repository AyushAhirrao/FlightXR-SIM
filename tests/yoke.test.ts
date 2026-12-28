import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { YOKE, yokeGrip } from '../src/cockpit/aircraft';

describe('yoke geometry', () => {
  it('places the two grips symmetrically about the column at rest', () => {
    const l = yokeGrip('left', 0, 0),
      r = yokeGrip('right', 0, 0);
    expect(l.x + r.x).toBeCloseTo(2 * YOKE.cx, 6);
    expect(l.y).toBeCloseTo(r.y, 6);
    expect(l.z).toBeCloseTo(YOKE.z0, 6);
  });

  it('turning right moves the right grip down and the left grip up', () => {
    const r0 = yokeGrip('right', 0, 0),
      r1 = yokeGrip('right', 0.5, 0);
    const l0 = yokeGrip('left', 0, 0),
      l1 = yokeGrip('left', 0.5, 0);
    expect(r1.y).toBeLessThan(r0.y);
    expect(l1.y).toBeGreaterThan(l0.y);
  });

  it('pulling back moves the yoke towards the pilot', () => {
    const a = yokeGrip('left', 0, 0, new Vector3()),
      b = yokeGrip('left', 0, 1, new Vector3());
    expect(b.z - a.z).toBeCloseTo(YOKE.travel, 6);
  });
});
