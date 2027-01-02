import { describe, expect, it } from 'vitest';
import { cloudAt, puffsOf } from '../src/world/clouds';
import { Governor, STEPS } from '../src/xr/quality';

const run = (g: Governor, secs: number, fps: number) => {
  for (let i = 0; i < secs * fps; i++) g.frame(1 / fps);
};
describe('picture sharpness', () => {
  /** a headset that manages full speed only up to a step */
  const heavy = (g: Governor, secs: number, from: number) => {
    for (let t = 0; t < secs;) {
      const dt = g.step >= from ? 1 / 72 : 1 / 36;
      g.frame(dt);
      t += dt;
    }
  };
  it('stays sharp at full speed and gives back when the picture is too heavy', () => {
    const g = new Governor();
    run(g, 30, 72);
    expect(g.step).toBe(0);
    heavy(g, 30, 2);
    expect(g.step).toBe(2);
  });
  it('does not go back at once to a step that was too heavy', () => {
    const g = new Governor();
    heavy(g, 60, 3);
    expect(g.step).toBe(3);
  });
  it('goes back to a sharp picture when a smaller one is no faster', () => {
    const g = new Governor();
    run(g, 60, 36);
    expect(g.step).toBe(1);
    run(g, 60, 36);
    expect(g.step).toBe(1);
  });
  it('never gives up much of the picture', () => {
    for (const [size] of STEPS) expect(size).toBeGreaterThanOrEqual(0.85);
  });
  it('ignores a single long hitch', () => {
    const g = new Governor();
    g.frame(1.5);
    run(g, 3, 72);
    expect(g.step).toBeLessThanOrEqual(1);
  });
});

describe('clouds', () => {
  const count = (cover: 'random' | 'clear' | 'few' | 'many', seed: number, at = 0) => {
    let n = 0;
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) if (cloudAt(i + at, j, cover, seed)) n++;
    return n;
  };
  it('follow the chosen amount', () => {
    expect(count('clear', 1)).toBe(0);
    expect(count('few', 1)).toBeLessThan(count('many', 1));
  });
  it('left to chance, some places are clear and some are not', () => {
    const n = Array.from({ length: 40 }, (_, k) => count('random', 7, k * 7));
    expect(Math.min(...n)).toBeLessThan(6);
    expect(Math.max(...n)).toBeGreaterThan(18);
  });
  it('are always the same for one seed, and never near the ground', () => {
    expect(cloudAt(3, 4, 'many', 9)).toEqual(cloudAt(3, 4, 'many', 9));
    for (let i = 0; i < 300; i++) {
      const c = cloudAt(i, 2, 'many', 5);
      if (c) for (const p of puffsOf(c)) expect(p[1] - p[3]).toBeGreaterThan(500);
    }
  });
});
