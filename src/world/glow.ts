// What a lens adds: light that spills over from very bright things, and corners a little darker than the middle. On ordinary screens
// only; in a headset the eye does this by itself. The finished picture is copied once and laid over itself in one pass.
import * as THREE from 'three';

export class Glow {
  private shot: THREE.FramebufferTexture | null = null;
  private size = new THREE.Vector2();
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat = new THREE.ShaderMaterial({
    uniforms: { uShot: { value: null }, uPx: { value: new THREE.Vector2() }, uNight: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D uShot; uniform vec2 uPx; uniform float uNight;
      // smaller copies of the picture, soft already; a ring of looks hides their squares
      vec3 spill(float lod) {
        vec2 r = uPx * exp2(lod); vec3 s = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7854 + lod;
          vec3 c = textureLod(uShot, vUv + vec2(cos(a), sin(a)) * r * (i % 2 == 0 ? 0.7 : 1.35), lod).rgb;
          float l = max(c.r, max(c.g, c.b));
          s += c * smoothstep(mix(0.84, 0.4, uNight), 1.0, l);
        }
        return s / 8.0;
      }
      void main() {
        vec3 b = spill(3.0) * 0.3 + spill(4.5) * 0.4 + spill(6.0) * 0.3;
        vec2 q = vUv - 0.5;
        float corner = 1.0 - 0.17 * smoothstep(0.25, 0.95, dot(q, q) * 2.0);
        gl_FragColor = vec4(b * mix(0.085, 0.3, uNight), corner);
      }`,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
    // light is added, the picture below is darkened towards the corners
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  constructor(private renderer: THREE.WebGLRenderer) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    q.frustumCulled = false;
    this.scene.add(q);
  }
  /** After the picture is done. */
  draw(night: number) {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const { x, y } = this.size;
    if (!this.shot || this.shot.image.width !== x || this.shot.image.height !== y) {
      this.shot?.dispose();
      this.shot = new THREE.FramebufferTexture(x, y);
      this.shot.generateMipmaps = true;
      this.shot.minFilter = THREE.LinearMipmapLinearFilter;
      this.shot.magFilter = THREE.LinearFilter;
      this.mat.uniforms.uShot.value = this.shot;
      this.mat.uniforms.uPx.value.set(1 / x, 1 / y);
    }
    this.mat.uniforms.uNight.value = night;
    r.copyFramebufferToTexture(this.shot);
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.scene, this.cam);
    r.autoClear = auto;
  }
}
