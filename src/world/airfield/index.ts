// Builds an airport from its layout file: ground, paint, lights, signs, buildings and what stands on the apron. The same code
// serves every airport; tools/bake_airport.py makes the layout for a new one.
import * as THREE from 'three';
import { Field, type FieldData } from '../../sim/field';
import { type AirportId, AIRPORTS } from '../../sim/places';
import { type Block, Solids } from '../../sim/solid';
import { buffer } from '../assets';
import { tarmac } from '../scenery';
import { heightAt } from '../terrain';
import { buildBlocks, Shade } from './buildings';
import { Cars } from './cars';
import { loadKit } from './kit';
import { Ground, layGround } from './ground';
import { Apron } from './life';
import { fieldLights, signs } from './lights';

/** Airports whose ground is known, by name. */
export const fields = new Map<AirportId, Field>();
const asked = new Map<AirportId, Promise<Field | null>>();
/** Layout of an airport; null if it cannot be loaded. */
export function loadField(id: AirportId): Promise<Field | null> {
  let p = asked.get(id);
  if (!p) {
    p = buffer(`scenery/${AIRPORTS[id].region}/fields/${id}.json`, false)
      .then((b) => {
        const f = new Field(id, JSON.parse(new TextDecoder().decode(b)) as FieldData);
        fields.set(id, f);
        return f;
      })
      .catch((e) => {
        console.warn('airport layout', id, e);
        asked.delete(id);
        return null;
      });
    asked.set(id, p);
  }
  return p;
}

export interface Airfield {
  f: Field;
  apron: Apron;
  cars: Cars;
  /** what cannot be driven through */
  solid: Solids;
  /** everything that depends on where the player is */
  update(dt: number, x: number, z: number, up: number, planes?: Block[][], soon?: Block[][]): void;
  /** the hour has changed: shadows fall elsewhere */
  relight(): void;
}
/** Airports that are standing in the scene right now. */
export const airfields = new Map<AirportId, Airfield>();

export async function buildAirfield(
  to: THREE.Object3D,
  id: AirportId,
  env: THREE.Texture | null,
  pause: () => Promise<void> = async () => {},
) {
  const [f] = await Promise.all([loadField(id), loadKit(env)]);
  if (!f) return null;
  await pause();
  // floodlights stand where airliners do
  const lit = f.stands.filter((s) => s.bridge || (f.rwy.width > 40 && s.room > 30)).map((s) => s.p[s.p.length - 1]),
    near = new Map<string, number>(),
    lamp = (x: number, z: number) => {
      const k = `${Math.round(x / 16)}_${Math.round(z / 16)}`;
      let v = near.get(k);
      if (v === undefined) {
        let d = 1e9;
        for (const p of lit) d = Math.min(d, (p[0] - x) ** 2 + (p[1] - z) ** 2);
        near.set(k, (v = 1 - THREE.MathUtils.smoothstep(Math.sqrt(d), 18, 120)));
      }
      return v;
    };
  const g = new Ground(undefined, lamp);
  layGround(g, f);
  g.build(to, await tarmac(), env);
  await pause();
  fieldLights(to, f);
  signs(to, f);
  await pause();
  const blocks = buildBlocks(to, f, env),
    shade = new Shade(to, blocks),
    solid = new Solids();
  for (const b of blocks) {
    const y = b.ring.map((p) => heightAt(...p));
    solid.add('a building', [{ ring: b.ring, lo: Math.min(...y) - 2, hi: Math.min(...y) + b.h }]);
  }
  await pause();
  const apron = new Apron(to, f, env, solid),
    cars = new Cars(to, f, solid),
    a: Airfield = {
      f,
      apron,
      cars,
      solid,
      update(dt, x, z, up, planes, soon) {
        apron.update(x, z, up);
        cars.update(dt, x, z, up, planes, soon);
      },
      relight() {
        shade.draw();
        apron.relight();
      },
    };
  airfields.set(id, a);
  return a;
}
