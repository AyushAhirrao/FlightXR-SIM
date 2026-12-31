// World assembly: photographic sky and lighting, real terrain around Santa Barbara (KSBA), airport and scenery.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { Flight } from '../sim/flight';
import { WIND } from '../sim/flight';
import { airportsIn, APRONS, frame, toRunway } from '../sim/places';
import { buffer, compressed, initTextures, json, LOW_MEMORY, sceneryDir, texture } from './assets';
import { buildBuildings, buildRunways, buildTrees, buildWindsock } from './scenery';
import type { OuterTerrain } from './outer';
import { buildSun } from './shadows';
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

/** Towards the sun, matching the sun position in the sky photograph. */
export const SUN_DIR = new THREE.Vector3(0.55, 0.743, 0.38).normalize();
const HORIZON = new THREE.Color(0xb4c3d6);

async function buildSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const [map, hdr] = await Promise.all([
    texture('textures/sky.webp', { maxSize: LOW_MEMORY ? 4096 : 0 }),
    buffer('textures/sky_env.hdr').then(async (b) => {
      const u = URL.createObjectURL(new Blob([b]));
      const t = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(u);
      URL.revokeObjectURL(u);
      return t;
    }),
  ]);
  map.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { map: { value: map }, horizon: { value: HORIZON } },
    vertexShader: `varying vec3 d; void main() { d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 horizon; varying vec3 d;
      void main() { vec3 n = normalize(d); float e = max(n.y, 0.0);
        vec2 uv = vec2(atan(n.z, n.x) * 0.15915494 + 0.5, 0.5 - asin(e) * 0.31830989);
        vec3 c = textureGrad(map, uv, dFdx(uv) * step(abs(dFdx(uv.x)), 0.3), dFdy(uv) * step(abs(dFdy(uv.x)), 0.3)).rgb;
        c = mix(horizon, c, smoothstep(-0.005, 0.075, n.y));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  dome.name = 'sky';
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  // Lighting environment from the HDR version. The sun itself is the directional light, so it is clipped here, and
  // the mirrored lower half of the panorama is replaced by sunlit ground.
  const d = hdr.image.data as Float32Array,
    w = hdr.image.width,
    h = hdr.image.height;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (y > h / 2) d.set([0.24, 0.22, 0.17], k);
      else for (let c = 0; c < 3; c++) d[k + c] = Math.min(d[k + c], 4);
    }
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  hdr.needsUpdate = true;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(hdr).texture;
  // The cabin sees mostly its own lining, with daylight entering through the windows around eye level. A separate
  // small environment gives it that light instead of the open sky.
  const cw = 64,
    ch = 32,
    cd = new Float32Array(cw * ch * 4);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const el = 90 - ((y + 0.5) / ch) * 180, // elevation, deg
        az = ((x + 0.5) / cw) * 360, // 0 = +x (sunny side), 270 = ahead
        ahead = Math.max(0, Math.cos(((az - 270) * Math.PI) / 180)),
        sunny = Math.max(0, Math.cos((az * Math.PI) / 180));
      let c = el > 38 ? [0.34, 0.33, 0.31] : el > -12 ? [1.05, 1.13, 1.25] : [0.16, 0.15, 0.135];
      const k = el > -12 && el <= 38 ? 0.75 + 0.7 * ahead + 0.6 * sunny : 1;
      c = c.map((v) => v * k);
      cd.set([c[0], c[1], c[2], 1], (y * cw + x) * 4);
    }
  const ct = new THREE.DataTexture(cd, cw, ch, THREE.RGBAFormat, THREE.FloatType);
  ct.mapping = THREE.EquirectangularReflectionMapping;
  ct.magFilter = ct.minFilter = THREE.LinearFilter;
  ct.flipY = true;
  ct.needsUpdate = true;
  const cabin = pm.fromEquirectangular(ct, null).texture;
  pm.dispose();
  hdr.dispose();
  return cabin;
}

export interface World {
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
  scene.fog = new THREE.FogExp2(HORIZON.getHex(), 0.000026);
  const sun = buildSun(scene, SUN_DIR);

  const [terrain, cabinEnv] = await Promise.all([buildTerrain(scene, renderer), buildSky(scene, renderer)]);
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
