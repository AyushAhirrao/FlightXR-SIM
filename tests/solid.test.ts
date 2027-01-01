import { describe, expect, it } from 'vitest';
import { aircraft, along, box, overlap, Solids, type Wings } from '../src/sim/solid';

const A320: Wings = {
  len: 37.6,
  dia: 3.95,
  span: 35.8,
  up: 3.9,
  wing: [12.2, 21.4, 7, 1.5, -1.25, 1.6],
  tail: [6, 5.8, 1.9, 5, 12.4, false],
  eng: [[5.75, -2, 11.7, 1.1, 4.2]],
  nose: 5.2,
};
describe('solid things', () => {
  it('knows when outlines touch, also when one is inside the other', () => {
    const a = box([0, 0], 0, 10, 10, 0, 1).ring;
    expect(overlap(a, box([9, 0], 0.7, 6, 6, 0, 1).ring)).toBe(true);
    expect(overlap(a, box([0, 0], 0.3, 2, 2, 0, 1).ring)).toBe(true);
    expect(overlap(box([0, 0], 0.3, 2, 2, 0, 1).ring, a)).toBe(true);
    expect(overlap(a, box([14, 0], 0, 6, 6, 0, 1).ring)).toBe(false);
  });
  it('points boxes the right way: heading 90 degrees is +x', () => {
    const xs = box([0, 0], Math.PI / 2, 2, 20, 0, 1).ring.map((p) => p[0]);
    expect(Math.max(...xs)).toBeCloseTo(10);
  });
  it('lets a cart stand under a wing, but not in an engine or the body', () => {
    const s = new Solids();
    s.add('aircraft', aircraft(A320, [0, 0], 0, 0));
    const cart = (x: number, z: number) => [box([x, z], 0, 1.6, 3, 0, 1.9)];
    expect(s.free(cart(12, 14))).toBe(true); // outer wing
    expect(s.free(cart(5.75, 8.5))).toBe(false); // engine
    expect(s.free([box([0, 12], 0, 2, 4, 0, 3)])).toBe(false); // body
    expect(s.free([box([12, 15], 0, 2.5, 8, 0, 5)])).toBe(false); // a tall truck under the wing
    expect(s.free(cart(25, 10))).toBe(true);
  });
  it('turns with the aircraft', () => {
    const s = new Solids();
    s.add('aircraft', aircraft(A320, [100, 50], 10, Math.PI / 2));
    // nose to +x: the tail is at smaller x
    expect(s.hits([box([75, 50], 0, 2, 2, 13, 14)]).length).toBe(1);
    expect(s.hits([box([125, 50], 0, 2, 2, 13, 14)]).length).toBe(0);
    expect(s.hits([box([75, 50], 0, 2, 2, 0, 9)]).length).toBe(0);
  });
  it('forgets what is taken away and follows what moves', () => {
    const s = new Solids(),
      a = s.add('van', [box([0, 0], 0, 2, 5, 0, 2)]),
      probe = [box([0, 0], 0, 1, 1, 0, 1)];
    expect(s.free(probe)).toBe(false);
    s.move(a, [box([200, 0], 0, 2, 5, 0, 2)]);
    expect(s.free(probe)).toBe(true);
    expect(s.hits([box([200, 0], 0, 1, 1, 0, 1)])).toEqual([a]);
    s.remove(a);
    expect(s.all.size).toBe(0);
    expect(s.free([box([200, 0], 0, 1, 1, 0, 1)])).toBe(true);
  });
  it('keeps a road free along its whole length', () => {
    const s = new Solids();
    s.add('road', along([[0, 0], [0, -100], [80, -100]], 7, 0, 4)); // prettier-ignore
    expect(s.free([box([2, -50], 0, 2, 2, 0, 1)])).toBe(false);
    expect(s.free([box([60, -98], 0, 2, 2, 0, 1)])).toBe(false);
    expect(s.free([box([20, -50], 0, 2, 2, 0, 1)])).toBe(true);
  });
});
