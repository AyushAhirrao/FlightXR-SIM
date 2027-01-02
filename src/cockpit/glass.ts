// Windscreens and canopies. A reflection only ever adds light (screen blending), so nothing dark is left on the glass.
// What it adds is live: the real sky and clouds, which slide across as the aircraft turns and banks, the sun's glint, and
// a soft glow of the sunlit cockpit. Two small cube maps are taken while loading; nothing extra is drawn in flight.
import * as THREE from 'three';
import { mood, sky as air, SUN_DIR } from '../world/mood';
import { LOW_MEMORY } from '../world/assets';

let marks: THREE.Texture;
const sky: { value: THREE.Texture } = { value: null }, // shared by all glass, world axes
  floor = { value: new THREE.Color(0.2, 0.19, 0.15) };
/** Tileable dust and a few hairline scratches; about 1 mm per pixel. */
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
  for (let i = 0; i < 24; i++) {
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
  for (let i = 0; i < 700; i++) {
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
  side?: THREE.Side;
  /** shader functions and a statement that opens the shape, using vB */
  shape?: [string, string];
}

/** Geometry must be in the aircraft frame, without a transform of its own. */
export function glassMaterial({ centre, radius, side = THREE.DoubleSide, shape }: GlassOptions) {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending, // screen: brightens, never darkens
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
    side,
    uniforms: {
      room: { value: null },
      sky,
      taken: { value: new THREE.Matrix3() }, // attitude of the aircraft when the cube map was taken
      centre: { value: centre },
      radius: { value: radius },
      sun: { value: SUN_DIR },
      glint: air.glint,
      ground: floor,
      marks: { value: wear() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vB, vN, vEye;
      void main() {
        vB = position; vN = normal;
        // from the view matrix: far from the origin, world positions are too coarse and the reflections would tremble
        vEye = -transpose(mat3(modelViewMatrix)) * modelViewMatrix[3].xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <own_depth>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vB, vN, vEye;
      uniform mat4 modelMatrix;
      uniform samplerCube room, sky; uniform sampler2D marks;
      uniform mat3 taken; uniform vec3 centre, sun, ground; uniform float radius, glint;
      ${shape?.[0] ?? ''}
      void main() {
        ${shape?.[1] ?? ''}
        float dust = texture2D(marks, vec2(vB.x - vB.z * 0.35, vB.y + vB.z * 0.9) * 2.0).r;
        vec3 V = normalize(vB - vEye), N = normalize(vN), q = vB - centre;
        if (dot(N, q) < 0.0) N = -N; // outwards
        bool inside = dot(N, V) > 0.0;
        if (inside) N = -N;
        float f = 0.04 + 0.96 * pow(1.0 - min(1.0, -dot(N, V)), 5.0);
        f = min(4.6 * f / (1.0 + f), 0.55); // both surfaces, stronger than bare glass so it reads in a headset
        mat3 M = mat3(modelMatrix);
        vec3 R = reflect(V, N), W = M * R;
        // the sky as it is in that direction now
        vec3 light = mix(ground, textureLod(sky, W, 1.5).rgb, smoothstep(-0.06, 0.04, W.y));
        // plain blue would only be haze: keep it low and let the clouds stand out
        light *= mix(0.45, 3.2, smoothstep(0.22, 0.8, dot(light, vec3(0.3, 0.5, 0.2))));
        float s = max(dot(W, sun), 0.0);
        light += glint * vec3(1.0, 0.94, 0.82) * (9.0 * pow(s, 700.0) + 1.6 * pow(s, 50.0) + 0.5 * pow(s, 9.0));
        if (inside) {
          // follow the ray to a sphere around the pilot, so the image keeps its place when the head moves
          float b = dot(q, R), k = sqrt(max(b * b - dot(q, q) + radius * radius, 0.0));
          // strongly blurred: soft window shapes and a glow, no picture of the panel
          // a fixed level: picked per pixel inside a branch, some graphics chips choose at random and the glass flickers
          vec4 c = textureLod(room, taken * (q + max(k - b, 0.05) * R), ${LOW_MEMORY ? '3.6' : '4.6'});
          // the glow follows the sunlight falling into the cockpit
          vec3 S = transpose(M) * sun;
          light = light * (1.0 - c.a) + c.rgb * (0.25 + 1.3 * max(dot(S, vec3(0.0, 0.8, 0.6)), 0.0));
        }
        #ifdef TONE_MAPPING
          light = toneMapping(light);
        #endif
        vec3 col = linearToOutputTexel(vec4(light, 1.0)).rgb * f;
        // forward scattering: dust is invisible until the sun is behind it
        float d = dust;
        if (inside) {
          float to = max(dot(M * V, sun), 0.0);
          col += glint * vec3(1.0, 0.96, 0.88) * (d * 0.4 * pow(to, 7.0) + 0.1 * pow(to, 10.0));
        }
        gl_FragColor = vec4(min(col, 1.0), 1.0);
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
  /** the hour has changed: photograph the sky again too */
  fresh = false,
) {
  if (fresh && sky.value) {
    sky.value.dispose();
    sky.value = null;
    floor.value.setRGB(...mood.ground).multiplyScalar(0.85);
  }
  const mats: THREE.ShaderMaterial[] = [];
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial;
    if (m?.uniforms?.room) {
      mats.push(m);
      hide = [...hide, o];
    }
  });
  if (!mats.length) return;
  if (!sky.value) {
    // the panorama behind everything, once
    const t = new THREE.WebGLCubeRenderTarget(LOW_MEMORY ? 128 : 256, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
      }),
      shown = scene.children.filter((c) => c.visible && c.name !== 'sky');
    shown.forEach((c) => (c.visible = false));
    new THREE.CubeCamera(0.1, 10, t).update(renderer, scene);
    shown.forEach((c) => (c.visible = true));
    sky.value = t.texture;
  }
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

const rooms = new Map<THREE.Object3D, THREE.WebGLRenderTarget>();
let mirrors: THREE.PMREMGenerator = null;
const NEUTRAL = new THREE.Color(1.2, 1.02, 0.74);
/**
 * What metal, knobs and the glass of the displays mirror: a photograph from the pilot's eye with the windows, the sky and
 * the ground in it, taken once per cockpit and hour. Costs nothing in flight, only a different picture is looked up.
 * Matt parts keep the even light set for the hour, `plain`.
 */
export function mirrorRoom(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  cabin: THREE.Object3D,
  eye: THREE.Vector3,
  plain: THREE.Texture,
  hide: THREE.Object3D[],
) {
  const shiny = new Set<THREE.MeshStandardMaterial>(),
    glass: THREE.Object3D[] = [];
  cabin.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
    if (!m?.isMeshStandardMaterial || m.roughnessMap) return;
    const dark = m.color.r + m.color.g + m.color.b < 0.06;
    if (m.metalness > 0.5 || (dark && m.roughness < 0.3)) shiny.add(m);
  });
  (cabin.parent ?? cabin).traverse((o) => {
    if (((o as THREE.Mesh).material as THREE.ShaderMaterial)?.uniforms?.room) glass.push(o);
  });
  // photographed in the plain light, or each picture would be brighter than the last
  for (const m of shiny) {
    m.envMap = plain;
    m.envMapIntensity = m.userData.shine ??= m.envMapIntensity;
    m.color.copy((m.userData.tone ??= m.color.clone()));
  }
  const out = [...hide, ...glass].filter((o) => o.visible);
  out.forEach((o) => (o.visible = false));
  const shot = new THREE.WebGLCubeRenderTarget(LOW_MEMORY ? 128 : 256, { type: THREE.HalfFloatType }),
    cam = new THREE.CubeCamera(0.05, 60000, shot),
    auto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  cam.position.copy(cabin.localToWorld(eye.clone()));
  cam.update(renderer, scene);
  renderer.shadowMap.autoUpdate = auto;
  out.forEach((o) => (o.visible = true));
  mirrors ??= new THREE.PMREMGenerator(renderer);
  const rt = mirrors.fromCubemap(shot.texture, rooms.get(cabin) as never);
  rooms.set(cabin, rt);
  shot.dispose();
  // a photograph holds less light than the open air: bring metal back to its brightness
  for (const m of shiny) {
    m.envMap = rt.texture;
    m.envMapIntensity = m.userData.shine * (m.metalness > 0.5 ? 2.1 : 1.7);
    // brushed metal looks grey under a blue sky: the eye corrects what a photograph does not
    if (m.metalness > 0.5) m.color.multiply(NEUTRAL);
  }
}
