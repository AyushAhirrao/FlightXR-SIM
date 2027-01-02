import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Airliner } from '../src/sim/a320';
import { Field, type FieldData } from '../src/sim/field';
import { GroundOps } from '../src/sim/ground';
import { AIRPORTS, useAirport } from '../src/sim/places';
import { Tower } from '../src/sim/tower';

describe('the tower', () => {
  it('gives the runway to one at a time, in the order they came', () => {
    const t = new Tower();
    expect(t.ask('a')).toBe(true);
    expect(t.ask('b')).toBe(false);
    t.tick(1);
    expect(t.ask('c')).toBe(false);
    expect(t.why('b')).toBe('departing');
    t.leave('a');
    for (let i = 0; i < 30; i++) {
      t.tick(1);
      expect(t.ask('c')).toBe(false);
      if (t.ask('b')) break;
    }
    expect(t.holder).toBe('b');
  });
  it('lets an arrival land before a departure lines up', () => {
    const t = new Tower();
    expect(t.ask('in', true, 70)).toBe(false);
    expect(t.ask('me')).toBe(false);
    expect(t.why('me')).toBe('landing');
    expect(t.ask('in', true, 50)).toBe(true);
    expect(t.ask('me')).toBe(false);
    t.leave('in');
    expect(t.ask('me')).toBe(true);
  });
  it('does not hold anybody for an arrival that is still far out', () => {
    const t = new Tower();
    t.ask('in', true, 120);
    expect(t.ask('me')).toBe(true);
    expect(t.ask('in', true, 30)).toBe(false);
  });
  it('sends nobody in while somebody waits to depart', () => {
    const t = new Tower();
    expect(t.room(130)).toBe(true);
    t.take('x', 'land');
    t.ask('me');
    expect(t.room(130)).toBe(false);
  });
  it('forgets who has gone away', () => {
    const t = new Tower();
    t.take('x');
    t.ask('gone');
    t.leave('x');
    for (let i = 0; i < 30; i++) t.tick(1);
    expect(t.ask('me')).toBe(true);
  });
});

it('the copilot waits at the holding point until the runway is free, and only then is cleared', () => {
  useAirport('ksba');
  const F = new Field('ksba', JSON.parse(readFileSync('public/scenery/ksba/fields/ksba.json', 'utf8')) as FieldData),
    y = AIRPORTS.ksba.elev,
    f = new Airliner(
      () => y,
      (x, z) => F.paved(x, z),
    ),
    g = new GroundOps(),
    said: string[] = [];
  let free = false;
  g.tower = () => (free ? '' : 'landing');
  expect(g.park(F, f, 'a320', 0.2)).toBe(true);
  g.auto = true;
  g.leave(f);
  const run = (secs: number) => {
    for (let t = 0; t < secs && g.phase !== 'ready'; t += 1 / 30) {
      f.step(1 / 30);
      const e = g.step(1 / 30, f);
      if (e) said.push(e.text);
    }
  };
  run(1300);
  expect(g.phase).toBe('taxi');
  expect(f.tel.gs).toBeLessThan(0.5);
  expect(F.offMain(f.pos.x, f.pos.z)).toBeGreaterThan(25);
  expect(said.some((s) => /hold short/i.test(s))).toBe(true);
  expect(said.some((s) => /cleared/i.test(s))).toBe(false);
  free = true;
  run(200);
  expect(g.phase).toBe('ready');
  expect(said.some((s) => /cleared for take-off/i.test(s))).toBe(true);
}, 60000);
