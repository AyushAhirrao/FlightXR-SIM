// World assembly: photographic sky and lighting, real terrain around Santa Barbara (KSBA), airport and scenery.
import * as THREE from 'three';
import type { Flight } from '../sim/flight';
import { type Field, inside, type Pt } from '../sim/field';
import { WIND } from '../sim/flight';
import { type AirportId, airportsIn, APRONS, frame, toRunway, useAirport } from '../sim/places';
import { compressed, initTextures, json, made, sceneryDir, texture } from './assets';
import { type Block, box } from '../sim/solid';
import { airfields, buildAirfield, fields as layouts, loadField } from './airfield';
import { buildClouds } from './clouds';
import { depthRanges } from './depth';
import { Globe } from './globe';
import { grade } from './grade';
import { leanLighting, surface } from './lean';
import { type Cover, hour, mood, setMood, sky, SUN_DIR, type TimeOfDay } from './mood';
import { city, buildBuildings, buildRunways, buildTrees, buildWindsock } from './scenery';
import type { OuterTerrain } from './outer';
import { Probe } from './probe';
import { buildSun } from './shadows';
import { buildSky } from './sky';
import { beyond, buildTerrain, clearTerrain, heightAt, loadExtension, origin, patchMesh, shared } from './terrain';

export { heightAt, origin };

/** Runways everywhere; at Santa Barbara the parallel taxiway, elsewhere the levelled strip beside the runway. */
export function isPaved(x: number, z: number) {
  for (const r of airportsIn(frame.region)) {
    if (layouts.get(r.airport)?.paved(x, z)) return true;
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
  globe: Globe;
  /** reflections of the surroundings */
  probe: Probe;
  redraw(): void;
  /** haze of the real weather; 0: the usual haze of the hour */
  haze: number;
  /** how overcast it is, 0..1; takes effect with setTime */
  grey: number;
  /** environment map for everything inside the cabin */
  cabinEnv: THREE.Texture;
  readonly outer: OuterTerrain | undefined;
  fitShadows(cabin: THREE.Vector3, size: number, centre: THREE.Vector3, half?: number): void;
  /** `near`: aircraft that road traffic has to mind; `soon`: where they are about to be. */
  update(f: Flight, t: number, near?: Block[][], soon?: Block[][]): void;
  /** Load the country beyond the first 82 km square. `quick` when a loading screen is up. Resolves at once if done. */
  extend(quick?: boolean): Promise<void>;
  readonly extended: boolean;
  /** Load and build what can be seen from a place. */
  settle(x: number, z: number): Promise<void>;
  /** Exchange the region for the one of this airport. Rejects if it cannot be loaded; nothing is left then. */
  travel(to: AirportId): Promise<void>;
}
interface OtherAirport {
  id: string;
  x: number;
  z: number;
  patches: number[][];
}

/**
 * Land does not move: its thousand positions are worked out again only when the whole scene is shifted or something is
 * added, not in every picture.
 */
function freeze(g: THREE.Group) {
  const all = g.updateMatrixWorld;
  let known = 0,
    x = NaN,
    z = NaN;
  // `force` says nothing here: the scene above sets it in every picture
  g.updateMatrixWorld = () => {
    const at = g.parent ? g.parent.matrixWorld.elements : g.matrixWorld.elements;
    if (known === g.children.length && at[12] === x && at[14] === z) {
      for (const c of g.children) if (c.userData.moves) c.updateMatrixWorld(true);
      return;
    }
    known = g.children.length;
    x = at[12];
    z = at[14];
    all.call(g, true);
  };
}

/** Runways, walls, trees: matt, and lit by the open sky. */
function dress(o: THREE.Object3D, env: THREE.Texture | null) {
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
    if (!m?.isMeshStandardMaterial) return;
    if (env) m.envMap = env;
    if (!Object.keys(m.defines ?? {}).some((k) => k.startsWith('LEAN_'))) surface(m, 'matt');
  });
}

/** A tree may stand here: not on a road, on tarmac, or in a house. */
const rooted = (x: number, z: number, y: number) => {
  const trunk = [box([x, z], 0, 2.4, 2.4, y, y + 4)];
  if (!city.solid.free(trunk)) return false;
  for (const { f, solid } of airfields.values())
    if (
      Math.hypot(f.rwy.x - x, f.rwy.z - z) < 9000 &&
      (f.offRoad(x, z) < 2 || f.offStrip(x, z) < 6 || f.offRunway(x, z) < 30 || f.onApron(x, z) || !solid.free(trunk))
    )
      return false;
  return true;
};
const CELL = 64,
  cell = (v: number) => Math.floor(v / CELL);
/** What an airport has built, by place: asked for every house of a whole city. */
const builtBy = new WeakMap<Field, { stands: Map<string, Pt[]>; rings: { ring: Pt[]; box: number[] }[] }>();
function built(f: Field) {
  let b = builtBy.get(f);
  if (b) return b;
  b = { stands: new Map(), rings: [] };
  for (const s of f.stands)
    for (const a of s.p) {
      const k = `${cell(a[0])}_${cell(a[1])}`,
        l = b.stands.get(k);
      if (l) l.push(a);
      else b.stands.set(k, [a]);
    }
  for (const { ring } of [...f.terminals, ...f.hangars]) {
    const x = ring.map((q) => q[0]),
      z = ring.map((q) => q[1]);
    b.rings.push({ ring, box: [Math.min(...x), Math.max(...x), Math.min(...z), Math.max(...z)] });
  }
  builtBy.set(f, b);
  return b;
}
/** The outline of a terminal or hangar that the airport itself has built. */
const own = (p: { x: number; y: number }[], x: number, z: number) => {
  const q = p.map((c): Pt => [c.x + x, c.y + z]),
    xs = q.map((c) => c[0]),
    zs = q.map((c) => c[1]),
    [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  for (const { f } of airfields.values()) {
    const { stands, rings } = built(f);
    // and anything standing where aircraft are parked
    for (let i = cell(x0 - 17); i <= cell(x1 + 17); i++)
      for (let k = cell(z0 - 17); k <= cell(z1 + 17); k++)
        if (stands.get(`${i}_${k}`)?.some((a) => q.some((c) => Math.hypot(a[0] - c[0], a[1] - c[1]) < 17))) return true;
    // and anything on a road: the corners may come close, no more
    if (
      q.some((c, i) => {
        const n = q[(i + 1) % q.length];
        return [0, 0.5].some((k) => f.offRoad(c[0] + (n[0] - c[0]) * k, c[1] + (n[1] - c[1]) * k) < -1.2);
      })
    )
      return true;
    for (const { ring, box: b } of rings) {
      if (x1 < b[0] - 4 || x0 > b[1] + 4 || z1 < b[2] - 4 || z0 > b[3] + 4) continue;
      // the two maps were drawn from different photos: a corner counts when it is inside or close
      const same = q.filter(
        (c) => inside(c, ring) || ring.some((r) => Math.hypot(r[0] - c[0], r[1] - c[1]) < 4),
      ).length;
      if (same > q.length * 0.45) return true;
    }
  }
  return false;
};
/** Everything that belongs to one region and goes when the aircraft moves to another one. */
async function loadLand(scene: THREE.Scene, renderer: THREE.WebGLRenderer, rest?: () => Promise<void>) {
  const group = new THREE.Group(),
    bag = (made.bag = new Set<THREE.Texture>());
  let dead = false;
  const alive = () => !dead;
  /** Free the graphics memory: a headset has no room for two regions. */
  const drop = () => {
    dead = true;
    airfields.clear();
    city.drop();
    for (const t of [terrain, ext]) if (t) t.outer.dead = true;
    group.removeFromParent();
    group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      m.geometry?.dispose();
      if (m.isInstancedMesh || (o as THREE.BatchedMesh).isBatchedMesh) m.dispose();
      for (const q of m.material ? [m.material].flat() : []) {
        for (const v of Object.values(q))
          if ((v as { isCanvasTexture?: boolean })?.isCanvasTexture) (v as THREE.Texture).dispose();
        q.dispose();
      }
    });
    for (const t of bag) t.dispose();
    bag.clear();
    if (made.bag === bag) made.bag = null;
  };
  let terrain: Awaited<ReturnType<typeof buildTerrain>> = null,
    ext: Awaited<ReturnType<typeof loadExtension>> | null = null,
    loading: Promise<void> | null = null,
    rush = false;
  const pause = () => new Promise<void>((r) => setTimeout(r, rush ? 0 : 30)),
    breathe = rest ?? (async () => {});

  try {
    const home = airportsIn(frame.region)[0],
      layout = await loadField(home.airport);
    const [t, city] = await Promise.all([
      buildTerrain(group, renderer, rest, layout ? { away: layout.clearance(), elev: home.elev } : undefined),
      texture(`${sceneryDir()}lights.png`, { srgb: false, aniso: 2 }),
    ]);
    terrain = t;
    sky.city.value = city;
    if (frame.region === 'ksba') sky.cityRect.value.set(-40960, -194560, 153600, 235520);
    else sky.cityRect.value.set(-40960, -40960, 81920, 81920);
    await breathe();
    const runway = await buildRunways(group, airportsIn(frame.region).slice(0, 1));
    await breathe();
    await buildAirfield(group, airportsIn(frame.region)[0].airport, null, breathe);
    await breathe();
    await buildBuildings(group, terrain.nearMaps, undefined, undefined, null, [], own, async () => {
      await breathe();
      return alive();
    });
    await breathe();
    const trees = await buildTrees(group, rooted),
      sock = buildWindsock(group, WIND);
    // reflections of the sky, for everything that has none of its own
    dress(group, scene.environment);
    scene.add(group);
    freeze(group);
    const fields: { a: OtherAirport; done: Promise<void> | null }[] = [],
      lights = [runway];

    /** Sharp ground and buildings of an airport, fetched once it comes into view. */
    const field = async (a: OtherAirport) => {
      const inside = a.z > -40960,
        water = inside ? terrain.water : ext.water;
      const photos: THREE.Texture[] = [];
      for (let k = 0; k < a.patches.length; k++) {
        const map = await compressed(`scenery/ksba/ext/${a.id}_${k}.ktx2`, { aniso: 16, count: false });
        if (dead) return map.dispose();
        const m = patchMesh(a.patches[k], map, water);
        photos.push(map);
        (m.material as THREE.MeshStandardMaterial).envMap = scene.environment;
        group.add(m);
        await pause();
      }
      await buildAirfield(group, a.id as AirportId, scene.environment, pause);
      await pause();
      const town = new THREE.Group();
      town.position.set(a.x, 0, a.z);
      if (dead) return;
      await buildBuildings(town, photos, `ext/b_${a.id}.json`, a, scene.environment, a.patches, own, async () => {
        await pause();
        return alive();
      });
      if (dead) return;
      dress(town, scene.environment);
      if (!dead) group.add(town);
    };
    const fetchField = (a: OtherAirport) => field(a).catch((e) => console.warn('airport scenery', a.id, e));
    const extend = async () => {
      const e = await loadExtension(group, renderer, scene.environment, pause, alive);
      if (dead) return;
      ext = e;
      lights.push(await buildRunways(group, airportsIn('ksba').slice(1), scene.environment));
      dress(group, scene.environment);
      for (const a of await json<OtherAirport[]>('scenery/ksba/ext/airports.json')) fields.push({ a, done: null });
    };
    let was = 0;
    return {
      drop,
      get terrain() {
        return terrain;
      },
      get extended() {
        return !!ext;
      },
      extend(quick: boolean) {
        if (frame.region !== 'ksba') return Promise.resolve();
        rush ||= quick;
        return (loading ??= extend().catch((e) => {
          loading = null;
          if (alive()) console.warn('scenery beyond the first map', e);
        }));
      },
      /** Everything seen from here, before a flight starts: nothing is left to build in the first seconds. */
      async settle(x: number, z: number) {
        await Promise.all(
          fields.filter((q) => Math.hypot(q.a.x - x, q.a.z - z) < 32000).map((q) => (q.done ??= fetchField(q.a))),
        );
      },
      update(f: Flight, t: number, near: Block[][], soon: Block[][]) {
        terrain.update(t, f.pos, f.vel);
        ext?.outer.update(f.pos, f.vel);
        for (const q of fields)
          if (!q.done && Math.hypot(q.a.x - f.pos.x, q.a.z - f.pos.z) < 32000) q.done = fetchField(q.a);
        // the country towards Los Angeles, before it comes into view
        if (!ext && !loading && frame.region === 'ksba' && f.pos.z < -6000) void this.extend(false);
        trees(f.pos);
        for (const l of lights) l.update(f.pos);
        const dt = Math.min(0.1, Math.max(0, t - was));
        was = t;
        for (const a of airfields.values()) a.update(dt, f.pos.x, f.pos.z, f.tel.agl, near, soon);
        sock(t);
      },
    };
  } catch (e) {
    drop();
    throw e;
  }
}

export async function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Promise<World> {
  initTextures(renderer);
  const fog = (scene.fog = new THREE.FogExp2(0, mood.haze));
  fog.color.copy(sky.horizon.value);
  const sun = buildSun(scene, SUN_DIR);
  depthRanges();
  leanLighting();
  grade();
  const [first, light] = await Promise.all([loadLand(scene, renderer), buildSky(scene, renderer)]),
    { cabinEnv } = light;
  let land: typeof first | null = first;
  const globe = new Globe(scene);
  beyond.height = (x, z) => globe.height(x, z);
  /** The detailed squares of the region: the endless map leaves them out. */
  let joined: boolean | null = null;
  const join = () => {
    const wide = !!land?.extended;
    if (joined === wide || !land) return;
    joined = wide;
    globe.use(
      [
        { x: 0, z: 0, half: 40960 },
        ...(wide && frame.region === 'ksba' ? [{ x: 35840, z: -117760, half: 76800 }] : []),
      ],
      scene.environment,
    );
  };
  const probe = new Probe(renderer, scene, light.hdr);
  let sunny = 1,
    cover: Cover = 'few',
    clock = 0;
  const clouds = buildClouds(scene),
    white = new THREE.Color();
  let deep = 0;
  return {
    cabinEnv,
    clouds,
    globe,
    haze: 0,
    grey: 0,
    get inCloud() {
      return deep;
    },
    setTime(t, flood) {
      if (t !== hour) setMood(t);
      light.relight(t, flood);
      sky.murk.value = Math.max(this.grey * 0.62, THREE.MathUtils.smoothstep(this.haze, 0.00005, 0.0003));
      sun.light(mood.light, mood.power);
      for (const a of airfields.values()) a.relight();
      probe.stale();
    },
    setClouds: (c) => {
      cover = c;
      clouds.set(c);
    },
    probe,
    /** something standing at the airport has moved */
    redraw: sun.again,
    get outer() {
      return land?.terrain.outer;
    },
    fitShadows: sun.fit,
    get extended() {
      return !!land?.extended;
    },
    extend: (quick = false) => land?.extend(quick) ?? Promise.resolve(),
    settle: (x, z) => land?.settle(x, z) ?? Promise.resolve(),
    async travel(to) {
      land?.drop();
      land = null;
      joined = null;
      clearTerrain();
      useAirport(to);
      setMood(hour); // the sun's direction depends on the region
      origin.set(0, 0, 0);
      // a short break between the heavy steps keeps the picture alive
      land = await loadLand(scene, renderer, () => new Promise((r) => setTimeout(r, 12)));
    },
    update(f, t, near = [], soon = []) {
      sky.time.value = t % 1000;
      deep += (clouds.update(f.pos) - deep) * 0.06;
      sky.inside.value = deep;
      fog.density =
        (this.haze || mood.haze) * (1 - 0.3 * Math.min(1, Math.max(0, f.pos.y) / 9000)) + deep * deep * 0.011;
      const g = Math.min(1, sky.murk.value * 1.5) * 0.75,
        h = sky.horizon.value,
        m = (h.r * 0.3 + h.g * 0.5 + h.b * 0.2) * 1.06;
      fog.color
        .copy(h)
        .lerp(white.setRGB(m, m, m), g)
        .lerp(white.copy(sky.shade.value).lerp(sky.lit.value, 0.6), deep);
      // a cloud between the aircraft and the sun takes most of its light away; others throw shadows on the land
      let block = 0;
      for (const c of clouds.list) {
        const x = c.x - f.pos.x,
          y = c.y + c.h * 0.45 - f.pos.y,
          z = c.z - f.pos.z,
          k = x * SUN_DIR.x + y * SUN_DIR.y + z * SUN_DIR.z;
        if (k <= 0) continue;
        const d = Math.hypot(x - SUN_DIR.x * k, (y - SUN_DIR.y * k) * 1.6, z - SUN_DIR.z * k) / c.r;
        block = Math.max(block, 1 - THREE.MathUtils.smoothstep(d, 0.5, 1));
      }
      const step = Math.min(0.1, Math.max(0, t - clock));
      clock = t;
      sunny += (1 - 0.72 * block - sunny) * (1 - Math.exp(-step * 1.1));
      sun.dim(sunny * (1 - 0.72 * sky.murk.value));
      shared.uShade.value.set(
        mood.night > 0.9 ? 0 : { clear: 0, few: 0.3, random: 0.36, many: 0.5 }[cover] * (1 - sky.murk.value),
        t * 7,
        t * 3,
      );
      // keep the aircraft near the drawing origin: graphics cards count in 32 bits
      const cell = 2048,
        far = Math.max(Math.abs(f.pos.x), Math.abs(f.pos.z)) > 3000;
      if (!far) origin.set(0, 0, 0);
      else if (Math.abs(f.pos.x - origin.x) > cell || Math.abs(f.pos.z - origin.z) > cell)
        origin.set(Math.round(f.pos.x / cell) * cell, 0, Math.round(f.pos.z / cell) * cell);
      scene.position.set(-origin.x, 0, -origin.z);
      sun.update(f.pos, f.q, f.tel.agl > 260, origin);
      land?.update(f, t, near, soon);
      join();
      if (land) globe.update(f.pos, f.tel.agl);
    },
  };
}
