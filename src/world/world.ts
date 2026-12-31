// World assembly: photographic sky and lighting, real terrain around Santa Barbara (KSBA), airport and scenery.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { Flight } from '../sim/flight';
import { WIND } from '../sim/flight';
import { airportsIn, frame, toRunway } from '../sim/places';
import { buffer, initTextures, LOW_MEMORY, texture } from './assets';
import { buildBuildings, buildRunways, buildTrees, buildWindsock } from './scenery';
import type { OuterTerrain } from './outer';
import { buildSun } from './shadows';
import { buildTerrain, heightAt } from './terrain';

export { heightAt };

/** Runways everywhere; at Santa Barbara the parallel taxiway, elsewhere the levelled strip beside the runway. */
export function isPaved(x: number, z: number) {
  for (const r of airportsIn(frame.region)) {
    const [u, v] = toRunway(r, x, z);
    if (Math.abs(v) > r.len / 2 + 60) continue;
    if (Math.abs(u) < r.width / 2 + 1) return true;
    if (r.airport === 'ksba' ? u > 100 && u < 135 : Math.abs(u) > 90 && Math.abs(u) < 420) return true;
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
}

export async function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Promise<World> {
  initTextures(renderer);
  scene.fog = new THREE.FogExp2(HORIZON.getHex(), 0.000026);
  const sun = buildSun(scene, SUN_DIR);

  const [terrain, cabinEnv] = await Promise.all([buildTerrain(scene, renderer), buildSky(scene, renderer)]);
  const [runway, , trees] = await Promise.all([
    buildRunways(scene),
    buildBuildings(scene, terrain.nearMaps),
    buildTrees(scene),
  ]);
  const sock = buildWindsock(scene, WIND);
  return {
    cabinEnv,
    outer: terrain.outer,
    fitShadows: sun.fit,
    update(f, t) {
      sun.update(f.pos, f.q, f.tel.agl > 260);
      terrain.update(t, f.pos, f.vel);
      trees(f.pos);
      runway.update(f.pos);
      sock(t);
    },
  };
}
