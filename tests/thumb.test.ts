import { describe, expect, it } from 'vitest';
import { Thumb } from '../src/input/thumb';

const DT = 1 / 72;
/** moves the stick along points, in straight lines of `n` pictures each; the most yaw and power seen */
const move = (t: Thumb, pts: [number, number][], n = 10) => {
  let yaw = 0,
    power = 0;
  for (let i = 1; i < pts.length; i++)
    for (let k = 1; k <= n; k++) {
      const q = k / n;
      t.read(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * q, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * q, DT);
      yaw = Math.max(yaw, Math.abs(t.yaw));
      power = Math.max(power, Math.abs(t.power));
    }
  return { yaw, power };
};

describe('thumbstick', () => {
  it('steering never moves the throttle, however crooked the thumb', () => {
    for (const s of [-1, 1])
      for (const y of [-0.6, -0.3, 0.3, 0.6]) {
        const r = move(new Thumb(), [[0, 0], [0.8 * s, y], [0.5 * s, y * 1.1], [0, 0]]); // prettier-ignore
        expect(r.power).toBe(0);
        expect(r.yaw).toBeGreaterThan(0.6);
      }
  });
  it('nor does going from full left to full right above the middle', () => {
    expect(move(new Thumb(), [[0, 0], [-0.9, -0.2], [0, -0.5], [0.9, -0.2], [0, 0]]).power).toBe(0); // prettier-ignore
  });
  it('power does not steer', () => {
    const r = move(new Thumb(), [[0, 0], [0.35, -0.9], [0.3, -0.7], [0, 0]]); // prettier-ignore
    expect(r.yaw).toBe(0);
    expect(r.power).toBeGreaterThan(0.5);
  });
  it('full push is full rate, a light one is far finer', () => {
    const t = new Thumb();
    t.read(0, -1, DT);
    expect(t.power).toBeCloseTo(1);
    t.read(0, -0.45, DT);
    expect(t.power).toBeGreaterThan(0);
    expect(t.power).toBeLessThan(0.15);
    t.read(0, 1, DT);
    expect(t.power).toBeCloseTo(-1);
  });
  it('changes from one to the other without letting go', () => {
    const t = new Thumb();
    t.read(0, -1, DT);
    t.read(0.8, -0.3, DT);
    expect(t.use).toBe('yaw');
    for (let i = 0; i < 40; i++) t.read(0, -0.9, DT);
    expect(t.use).toBe('power');
  });
});
