import { describe, expect, it } from 'vitest';
import { Contact } from '../src/sim/contact';
import { Flight } from '../src/sim/flight';
import { box, Solids } from '../src/sim/solid';

const make = (speed: number) => {
  const f = new Flight(
    () => 0,
    () => true,
  );
  f.placeAt(0, 0, 0);
  f.vel.set(0, 0, -speed);
  return f;
};
const wall = () => {
  const s = new Solids();
  s.add('a building', [box([0, -30], 0, 40, 4, -2, 10)]);
  return s;
};
const roll = (f: Flight, s: Solids, v: number, secs: number) => {
  const c = new Contact();
  let said: string | null = null;
  for (let t = 0; t < secs && !f.crashed; t += 1 / 30) {
    f.vel.set(0, 0, -v);
    f.pos.z -= v / 30;
    said = c.step(1 / 30, f, 'c172', (b) => s.hits(b)) ?? said;
  }
  return said;
};
describe('contact', () => {
  it('is an accident at speed', () => {
    const f = make(10);
    roll(f, wall(), 10, 6);
    expect(f.crashed).toBe(true);
    expect(f.crashReason).toBe('Hit a building');
  });
  it('stops the aircraft at walking pace, in front of the wall', () => {
    const f = make(1);
    expect(roll(f, wall(), 1, 60)).toBe('Blocked by a building');
    expect(f.crashed).toBe(false);
    expect(f.pos.z).toBeLessThan(-20);
    expect(f.pos.z).toBeGreaterThan(-28);
  });
  it('flies over it unharmed', () => {
    const f = make(30);
    f.pos.y += 30;
    f.onGround = false;
    roll(f, wall(), 30, 3);
    expect(f.crashed).toBe(false);
  });
  it('does not mind what touched it at the start', () => {
    const f = make(0),
      s = new Solids();
    s.add('a vehicle', [box([0, -1], 0, 2, 2, 0, 2)]);
    roll(f, s, 3, 0.5);
    expect(f.crashed).toBe(false);
  });
});
