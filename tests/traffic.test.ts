import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { expect, it } from 'vitest';
import { Field, type FieldData } from '../src/sim/field';
it('the largest airport is ready quickly, and a route takes a few milliseconds', () => {
  const d = JSON.parse(readFileSync('public/scenery/ksba/fields/klax.json', 'utf8')) as FieldData;
  let t = performance.now();
  const f = new Field('klax', d),
    made = performance.now() - t;
  t = performance.now();
  const s = f.standFor(36, true, 0.5);
  for (let i = 0; i < 5; i++) f.toStand(-300, s);
  const way = (performance.now() - t) / 5;
  process.stderr.write(`D layout ${made.toFixed(0)} ms, route ${way.toFixed(1)} ms\n`);
  expect(made).toBeLessThan(1500);
  expect(way).toBeLessThan(120);
});
