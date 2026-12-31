// World assembly: photographic sky and lighting, real terrain around Santa Barbara (KSBA), airport and scenery.
import * as THREE from 'three';
import type { Flight } from '../sim/flight';
import { WIND } from '../sim/flight';
import { airportsIn, APRONS, frame, toRunway } from '../sim/places';
import { compressed, initTextures, json, sceneryDir, texture } from './assets';
import { buildClouds } from './clouds';
import { type Cover, hour, mood, setMood, sky, SUN_DIR, type TimeOfDay } from './mood';
import { buildBuildings, buildRunways, buildTrees, buildWindsock } from './scenery';
import type { OuterTerrain } from './outer';
import { buildSun } from './shadows';
import { buildSky } from './sky';
import { buildTerrain, heightAt, loadExtension, origin, patchMesh } from './terrain';

export { heightAt, origin };

/** Runways everywhere; at Santa Barbara the parallel taxiway, elsewhere the levelled strip beside the runway. */
export function isPaved(x: number, z: number) {
  for (const r of airportsIn(frame.region)) {
    const [u, v] = toRunway(r, x, z);
    for (const [a, b, c, d] of APRONS[r.airport] ?? []) if (u > a && u < b && v > c && v < d) return true;
    if (Math.abs(v) > r.len / 2 + 60) continue;
    if (Math.abs(u) < r.width / 2 + 1) return true;
    if (r.airport === 'ksba' && u > 100 && u < 135) return true;
    if (r.airport === 'vabb' && Math.abs(u) > 90 && Math.abs(u) < 420) return true;
  }
  return false;
}

export interface World {
  /** Time of day, cockpit flood light 0..1.6, and clouds. */
  setTime(t: TimeOfDay, flood: number): void;
  setClouds(c: Cover): void;
  /** how deep inside a cloud the aircraft is, 0..1 */
  readonly inCloud: number;
  clouds: ReturnType<typeof buildClouds>;
  /** environment map for everything inside the cabin */
  cabinEnv: THREE.Texture;
  outer: OuterTerrain;
  fitShadows(cabin: THREE.Vector3, size: number, centre: THREE.Vector3, half?: number): void;
  update(f: Flight, t: number): void;
  /** Load the country beyond the first 82 km square. `quick` when a loading screen is up. Resolves at once if done. */
  extend(quick?: boolean): Promise<void>;
  readonly extended: boolean;
}
interface OtherAirport {
  id: string;
  x: number;
  z: number;
  patches: number[][];
}

export async function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Promise<World> {
  initTextures(renderer);
  const fog = (scene.fog = new THREE.FogExp2(0, mood.haze));
  fog.color.copy(sky.horizon.value);
  const sun = buildSun(scene, SUN_DIR);

  const [terrain, light, city] = await Promise.all([
      buildTerrain(scene, renderer),
      buildSky(scene, renderer),
      texture(`${sceneryDir()}lights.png`, { srgb: false, aniso: 2 }),
    ]),
    { cabinEnv } = light;
  sky.city.value = city;
  if (frame.region === 'ksba') sky.cityRect.value.set(-40960, -163840, 122880, 204800);
  else sky.cityRect.value.set(-40960, -40960, 81920, 81920);
  const clouds = buildClouds(scene),
    white = new THREE.Color();
  let deep = 0;
  const [runway, , trees] = await Promise.all([
    buildRunways(scene, airportsIn(frame.region).slice(0, 1)),
    buildBuildings(scene, terrain.nearMaps),
    buildTrees(scene),
  ]);
  const sock = buildWindsock(scene, WIND);
  const fields: { a: OtherAirport; asked: boolean }[] = [],
    lights = [runway];
  let ext: Awaited<ReturnType<typeof loadExtension>> | null = null,
    loading: Promise<void> | null = null,
    rush = false;
  const pause = () => new Promise<void>((r) => (rush ? r() : setTimeout(r, 30)));

  /** Sharp ground and buildings of an airport, fetched once it comes into view. */
  async function field(a: OtherAirport) {
    const inside = a.z > -40960,
      water = inside ? terrain.water : ext.water;
    const photos: THREE.Texture[] = [];
    for (let k = 0; k < a.patches.length; k++) {
      const map = await compressed(`${sceneryDir()}ext/${a.id}_${k}.ktx2`, { aniso: 16, count: false }),
        m = patchMesh(a.patches[k], map, water);
      photos.push(map);
      (m.material as THREE.MeshStandardMaterial).envMap = scene.environment;
      scene.add(m);
      await pause();
    }
    const town = new THREE.Group();
    town.position.set(a.x, 0, a.z);
    scene.add(town);
    await buildBuildings(town, photos, `ext/b_${a.id}.json`, a, scene.environment, a.patches);
  }
  const extend = async () => {
    ext = await loadExtension(scene, renderer, scene.environment, pause);
    lights.push(await buildRunways(scene, airportsIn(frame.region).slice(1), scene.environment));
    for (const a of await json<OtherAirport[]>(`${sceneryDir()}ext/airports.json`)) fields.push({ a, asked: false });
  };
  const nearFields = (x: number, z: number, r: number) =>
    fields
      .filter((q) => !q.asked && Math.hypot(q.a.x - x, q.a.z - z) < r)
      .map((q) => {
        q.asked = true;
        return field(q.a).catch((e) => console.warn('airport scenery', q.a.id, e));
      });
  return {
    cabinEnv,
    clouds,
    get inCloud() {
      return deep;
    },
    setTime(t, flood) {
      if (t !== hour) setMood(t);
      light.relight(t, flood);
      sun.light(mood.light, mood.power);
    },
    setClouds: (c) => clouds.set(c),
    outer: terrain.outer,
    fitShadows: sun.fit,
    get extended() {
      return !!ext;
    },
    extend(quick = false) {
      if (frame.region !== 'ksba') return Promise.resolve();
      rush ||= quick;
      return (loading ??= extend().catch((e) => {
        loading = null;
        console.warn('scenery beyond the first map', e);
      }));
    },
    update(f, t) {
      sky.time.value = t % 1000;
      deep += (clouds.update(f.pos) - deep) * 0.06;
      sky.inside.value = deep;
      fog.density = mood.haze + deep * deep * 0.011;
      fog.color.copy(sky.horizon.value).lerp(white.copy(sky.shade.value).lerp(sky.lit.value, 0.6), deep);
      // keep the aircraft near the drawing origin: graphics cards count in 32 bits
      const cell = 4096,
        far = Math.max(Math.abs(f.pos.x), Math.abs(f.pos.z)) > 12000;
      if (!far) origin.set(0, 0, 0);
      else if (Math.abs(f.pos.x - origin.x) > cell || Math.abs(f.pos.z - origin.z) > cell)
        origin.set(Math.round(f.pos.x / cell) * cell, 0, Math.round(f.pos.z / cell) * cell);
      scene.position.set(-origin.x, 0, -origin.z);
      sun.update(f.pos, f.q, f.tel.agl > 260, origin);
      terrain.update(t, f.pos, f.vel);
      ext?.outer.update(f.pos, f.vel);
      nearFields(f.pos.x, f.pos.z, 32000);
      trees(f.pos);
      for (const l of lights) l.update(f.pos);
      sock(t);
    },
  };
}
