// Windscreens and canopies. The glass reflects like two uncoated surfaces: a faint image of the cockpit, the sky through
// the other windows and a glint of the sun, all stronger at shallow angles. Dust and wiping marks light up towards the
// sun. The cockpit image is one small cube map taken while loading, so nothing extra is drawn in flight.
import * as THREE from 'three';
import { SUN_DIR } from '../world/world';
import { LOW_MEMORY } from '../world/assets';

let marks: THREE.Texture;
/** Tileable dust, fine scratches and wiping marks; about 1 mm per pixel. */
function wear() {
  if (marks) return marks;
  const n = 512,
    c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  let a = 11;
  const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#000';
  g.fillRect(0, 0, n, n);
  const wrapped = (x: number, y: number, m: number, f: () => void) => {
    for (const i of [-n, 0, n])
      for (const j of [-n, 0, n]) {
        if (x + i < -m || x + i > n + m || y + j < -m || y + j > n + m) continue;
        g.save();
        g.translate(x + i, y + j);
        f();
        g.restore();
      }
  };
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    // wiping marks: wide faint arcs
    const x = r() * n,
      y = r() * n,
      R = 60 + r() * 110,
      s = r() * 6,
      w = 8 + r() * 26,
      o = 0.02 + r() * 0.035;
    wrapped(x, y, R + 30, () => {
      g.strokeStyle = `rgba(255,255,255,${o})`;
      g.lineWidth = w;
      g.beginPath();
      g.arc(0, 0, R, s, s + 0.9);
      g.stroke();
    });
  }
  for (let i = 0; i < 60; i++) {
    const x = r() * n,
      y = r() * n,
      l = 10 + r() * 50,
      t = r() * 6,
      o = 0.08 + r() * 0.2;
    wrapped(x, y, 70, () => {
      g.rotate(t);
      g.strokeStyle = `rgba(255,255,255,${o})`;
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(l / 2, l * 0.12, l, 0);
      g.stroke();
    });
  }
  for (let i = 0; i < 900; i++) {
    const x = r() * n,
      y = r() * n,
      q = 0.35 + Math.pow(r(), 6) * 1.5,
      o = 0.15 + r() * 0.5;
    wrapped(x, y, 3, () => {
      g.fillStyle = `rgba(255,255,255,${o})`;
      g.beginPath();
      g.arc(0, 0, q, 0, 7);
      g.fill();
    });
  }
  marks = new THREE.CanvasTexture(c);
  marks.wrapS = marks.wrapT = THREE.RepeatWrapping;
  marks.anisotropy = 4;
  return marks;
}

export interface GlassOptions {
  /** pilot's eye in the aircraft frame: the cube map is taken from here */
  centre: THREE.Vector3;
  /** distance from there to the things reflected, m */
  radius: number;
  /** colour of the glass itself and its strength */
  tint?: [number, number, number, number];
  side?: THREE.Side;
  /** shader functions and a statement that opens the shape, using vB */
  shape?: [string, string];
}

/** Geometry must be in the aircraft frame, without a transform of its own. */
export function glassMaterial({ centre, radius, tint = [0, 0, 0, 0], side = THREE.DoubleSide, shape }: GlassOptions) {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side,
    uniforms: {
      room: { value: null },
      taken: { value: new THREE.Matrix3() }, // attitude of the aircraft when the cube map was taken
      centre: { value: centre },
      radius: { value: radius },
      tint: { value: new THREE.Vector4(...tint) },
      sun: { value: SUN_DIR },
      marks: { value: wear() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vB, vN, vEye;
      void main() {
        vB = position; vN = normal;
        vEye = transpose(mat3(modelMatrix)) * (cameraPosition - modelMatrix[3].xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vB, vN, vEye;
      uniform mat4 modelMatrix;
      uniform samplerCube room; uniform sampler2D marks;
      uniform mat3 taken; uniform vec3 centre, sun; uniform float radius; uniform vec4 tint;
      ${shape?.[0] ?? ''}
      void main() {
        ${shape?.[1] ?? ''}
        vec3 V = normalize(vB - vEye), N = normalize(vN), q = vB - centre;
        if (dot(N, q) < 0.0) N = -N; // outwards
        bool inside = dot(N, V) > 0.0;
        if (inside) N = -N;
        float f = 0.04 + 0.96 * pow(1.0 - min(1.0, -dot(N, V)), 5.0);
        f = min(3.2 * f / (1.0 + f), 0.6); // both surfaces, slightly stronger than bare glass so it reads in a headset
        vec3 R = reflect(V, N), W = mat3(modelMatrix) * R;
        float up = W.y;
        vec3 light = mix(vec3(0.27, 0.25, 0.2), mix(vec3(0.86, 0.94, 1.05), vec3(0.17, 0.32, 0.62), pow(clamp(up, 0.0, 1.0), 0.5)), smoothstep(-0.03, 0.03, up));
        float s = max(dot(W, sun), 0.0);
        light += vec3(1.0, 0.94, 0.82) * (5.0 * pow(s, 1500.0) + 0.35 * pow(s, 60.0));
        if (inside) {
          // follow the ray to a sphere around the pilot, so the image keeps its place when the head moves
          float b = dot(q, R), k = sqrt(max(b * b - dot(q, q) + radius * radius, 0.0));
          vec4 c = textureCube(room, taken * (q + max(k - b, 0.05) * R), 0.7);
          light = c.rgb + light * (1.0 - c.a);
        }
        // forward scattering: marks are nearly invisible until the light is behind them
        float d = texture2D(marks, vec2(vB.x - vB.z * 0.35, vB.y + vB.z * 0.9) * 2.0).r,
          to = max(dot(mat3(modelMatrix) * V, sun), 0.0);
        d *= inside ? 0.07 + 0.55 * pow(to, 5.0) : 0.05;
        float a = f + tint.a + d;
        gl_FragColor = vec4((light * f + tint.rgb * tint.a + vec3(0.92, 0.9, 0.85) * d) / a, min(a, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return m;
}

/** Photograph the cockpit from the pilot's eye for its own windows. `hide`: parts that must not reflect themselves. */
export function captureRoom(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  root: THREE.Object3D,
  hide: THREE.Object3D[],
) {
  const mats: THREE.ShaderMaterial[] = [];
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial;
    if (m?.uniforms?.room) {
      mats.push(m);
      hide = [...hide, o];
    }
  });
  if (!mats.length) return;
  const old = mats[0].uniforms.room.value as THREE.Texture & { renderTarget?: THREE.WebGLRenderTarget };
  const target = new THREE.WebGLCubeRenderTarget(LOW_MEMORY ? 128 : 256, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cam = new THREE.CubeCamera(0.03, 12, target),
    bg = scene.background,
    alpha = renderer.getClearAlpha(),
    auto = renderer.shadowMap.autoUpdate;
  const off = [...hide, ...scene.children.filter((c) => c !== root && !(c as THREE.Light).isLight)].filter(
    (o) => o.visible,
  );
  off.forEach((o) => (o.visible = false));
  scene.background = null;
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearAlpha(0);
  root.updateMatrixWorld(true);
  cam.position.copy(root.localToWorld((mats[0].uniforms.centre.value as THREE.Vector3).clone()));
  cam.update(renderer, scene);
  renderer.setClearAlpha(alpha);
  renderer.shadowMap.autoUpdate = auto;
  scene.background = bg;
  off.forEach((o) => (o.visible = true));
  for (const m of mats) {
    m.uniforms.room.value = target.texture;
    m.uniforms.taken.value.setFromMatrix4(root.matrixWorld);
  }
  old?.dispose();
}
