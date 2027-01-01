// What shiny things outside mirror: a small all-round photograph of the real surroundings, taken again when the aircraft has moved
// on. Paint, glass and metal look it up like any other reflection, so it costs nothing while it stays the same.
import * as THREE from 'three';
import { LOW_MEMORY } from './assets';

const shiny = new Set<THREE.MeshStandardMaterial>();
let map: THREE.Texture | null = null;
/** From now on this material mirrors the surroundings. */
export function mirrors<T extends THREE.Material>(m: T, strength?: number): T {
  const s = m as unknown as THREE.MeshStandardMaterial;
  if (strength !== undefined) s.envMapIntensity = strength;
  shiny.add(s);
  if (map) s.envMap = map;
  return m;
}

/** Sheet metal is never quite flat: reflections run in slow waves over it. `p`: a position on the body. */
export const ripple = (p: string) => /* glsl */ `#include <clearcoat_normal_fragment_begin>
  #ifdef USE_CLEARCOAT
  {
    vec3 q = ${p};
    clearcoatNormal = normalize(clearcoatNormal + 0.011 * vec3(sin(q.z * 2.35 + q.y * 1.3) + 0.5 * sin(q.z * 7.1 + q.y * 3.0), sin(q.z * 2.9 + 1.7 * q.y) + 0.5 * sin(q.y * 8.3 + q.z * 2.0), sin(q.z * 1.9 + q.x * 2.7)));
  }
  #endif`;
/** A thick polished coat: reflects twice as much head-on as ordinary varnish. */
export const polish = `#include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
  material.clearcoatF0 = vec3(0.085);
  #endif`;

export class Probe {
  private pmrem: THREE.PMREMGenerator;
  private out: THREE.WebGLRenderTarget;
  private cube: THREE.WebGLCubeRenderTarget;
  private cam: THREE.CubeCamera;
  private face = -1;
  private at = new THREE.Vector3(1e9, 0, 0);
  private wait = 0;
  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    /** the sky alone, until the first photograph */
    first: THREE.Texture,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.out = this.pmrem.fromEquirectangular(first);
    // the same size as the first one, so that the result fits into the same texture
    this.cube = new THREE.WebGLCubeRenderTarget((first.image as { width: number }).width / 4, {
      type: THREE.HalfFloatType,
    });
    this.cam = new THREE.CubeCamera(1.2, 60000, this.cube);
    this.cam.update = () => {};
    map = this.out.texture;
    for (const m of shiny) {
      m.envMap = map;
      m.needsUpdate = true;
    }
  }
  /** `now`: all at once, behind a dark screen. Otherwise one side per picture, when there is a reason. */
  update(dt: number, pos: THREE.Vector3, up: number, hide: THREE.Object3D[], now = false) {
    this.wait -= dt;
    const xr = this.renderer.xr.isPresenting,
      // near buildings the surroundings change quickly, high up hardly
      far = (xr ? 3 : 1) * (up < 60 ? 70 : 250 + up * 0.8),
      due = this.at.distanceTo(pos) > far && this.wait <= 0;
    if (this.face < 0 && !due && !now) return;
    if (this.face < 0) {
      this.face = 0;
      this.at.copy(pos);
      this.wait = xr ? 9 : LOW_MEMORY ? 5 : 1.5;
      // as seen from the height of the cabin roof
      this.cam.position.copy(pos).y += 2.5;
      this.cam.updateMatrixWorld(true);
      if (this.cam.coordinateSystem !== this.renderer.coordinateSystem) {
        this.cam.coordinateSystem = this.renderer.coordinateSystem;
        this.cam.updateCoordinateSystem();
      }
    }
    const r = this.renderer,
      old = r.getRenderTarget(),
      on = r.xr.enabled,
      auto = r.shadowMap.autoUpdate,
      off = hide.filter((o) => o?.visible);
    off.forEach((o) => (o.visible = false));
    r.xr.enabled = false;
    r.shadowMap.autoUpdate = false;
    // the whole scene is shifted to keep numbers small: the camera goes with it
    this.scene.add(this.cam);
    this.cam.updateMatrixWorld(true);
    do {
      r.setRenderTarget(this.cube, this.face);
      r.render(this.scene, this.cam.children[this.face] as THREE.Camera);
      this.face++;
    } while (now && this.face < 6);
    this.cam.removeFromParent();
    off.forEach((o) => (o.visible = true));
    if (this.face >= 6) {
      this.face = -1;
      this.pmrem.fromCubemap(this.cube.texture as THREE.CubeTexture, this.out as THREE.WebGLCubeRenderTarget);
    }
    r.setRenderTarget(old);
    r.xr.enabled = on;
    r.shadowMap.autoUpdate = auto;
  }
  /** The light has changed: take a new one soon. */
  stale() {
    this.at.x = 1e9;
    this.wait = 0;
  }
}
