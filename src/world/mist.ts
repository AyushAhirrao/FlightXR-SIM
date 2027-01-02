// What hides the world while it is being changed: bright mist outside the windows, as inside a cloud. The cockpit stays where it
// is, so nobody is left in the dark with a headset on.
import * as THREE from 'three';
import { SPLIT } from './depth';
import { sky } from './mood';

export class Mist {
  readonly mesh: THREE.Mesh;
  private k = { value: 0 };
  constructor() {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        transparent: true,
        depthFunc: THREE.LessEqualDepth,
        uniforms: { k: this.k, lit: sky.lit, shade: sky.shade, horizon: sky.horizon, time: sky.time },
        // in front of everything outside, behind everything of our own
        vertexShader: /* glsl */ `varying vec3 d;
          void main() {
            d = mat3(modelMatrix) * position;
            gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
            gl_Position.z = (projectionMatrix[0][2] > 0.0 ? ${(SPLIT + 1e-5).toFixed(6)} : -0.999999) * gl_Position.w;
          }`,
        fragmentShader: /* glsl */ `varying vec3 d; uniform float k, time; uniform vec3 lit, shade, horizon;
          void main() {
            vec3 n = normalize(d);
            // thicker and thinner banks that drift by, never a picture of something
            float bank = sin(n.x * 3.1 + time * 0.13) * sin(n.z * 2.7 - time * 0.09) + 0.5 * sin(n.y * 5.0 + n.x * 2.0 + time * 0.11);
            vec3 c = mix(mix(shade, lit, 0.5), horizon, 0.25) * (1.0 + 0.16 * n.y + 0.035 * bank);
            gl_FragColor = vec4(c, k);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.name = 'mist';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3.5; // after the world, before our own windows
    this.mesh.visible = false;
  }
  get level() {
    return this.k.value;
  }
  set level(v: number) {
    this.k.value = THREE.MathUtils.clamp(v, 0, 1);
    this.mesh.visible = this.k.value > 0;
    (this.mesh.material as THREE.Material).depthWrite = this.k.value >= 1;
  }
}
