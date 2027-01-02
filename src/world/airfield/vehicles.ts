// Small things of the apron that are drawn by code, the paint they share with the jet bridges, and the soft shadows under vehicles.
// The vehicles themselves are in kit.ts.
import { ON_TARMAC } from './ground';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mirrors } from '../probe';
import { painted } from '../shadows';
import { worn } from '../surface';
import { type Model, sizeOf } from './kit';

/** What a surface is; read by the shader. 1 is glass. */
const METAL = 3,
  PLAIN = 6;

function finish(g: THREE.BufferGeometry, kind: number, colour: number) {
  const n = g.attributes.position.count,
    c = new THREE.Color(colour),
    col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
  return g.index ? g.toNonIndexed() : g;
}
/** Traffic cone. */
export const cone = () =>
  mergeGeometries([
    finish(new THREE.CylinderGeometry(0.03, 0.14, 0.68, 14).translate(0, 0.38, 0), PLAIN, 0xb5471c),
    finish(new THREE.CylinderGeometry(0.066, 0.09, 0.14, 14).translate(0, 0.44, 0), PLAIN, 0xd8d9d9),
    finish(new THREE.BoxGeometry(0.38, 0.04, 0.38).translate(0, 0.02, 0), PLAIN, 0x1a1b1c),
  ]);
/** From the tug to the nose wheel. */
export const towBar = () =>
  mergeGeometries([
    finish(
      new THREE.CylinderGeometry(0.07, 0.07, 4.4, 10).rotateX(Math.PI / 2).translate(0, 0.52, -5.0),
      PLAIN,
      0x8c2f20,
    ),
    finish(new THREE.BoxGeometry(0.9, 0.1, 0.14).translate(0, 0.5, -7.25), METAL, 0x55585a),
    ...[-0.2, 0.2].map((x) =>
      finish(
        new THREE.CylinderGeometry(0.16, 0.16, 0.1, 12).rotateZ(Math.PI / 2).translate(x, 0.16, -5.6),
        PLAIN,
        0x141414,
      ),
    ),
    finish(new THREE.BoxGeometry(0.06, 0.4, 0.06).translate(0, 0.32, -5.6), METAL, 0x55585a),
  ]);
let blobG: THREE.BufferGeometry;
const blobM: THREE.MeshBasicMaterial[] = [];
/** Soft dark patches under vehicles: what makes them stand on the ground instead of floating over it. Parked ones have real shadows
 * near the player. */
export function blobs(n: number, moving = false) {
  if (!blobG) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, 64, 64);
    g.filter = 'blur(5px)';
    g.fillStyle = '#fff';
    g.fillRect(11, 9, 42, 46);
    const map = new THREE.CanvasTexture(c);
    blobG = new THREE.PlaneGeometry(1.35, 1.25).rotateX(-Math.PI / 2);
    const soft = () =>
      new THREE.MeshBasicMaterial({
        color: 0x04060a,
        alphaMap: map,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: ON_TARMAC - 20,
      });
    blobM.push(painted(soft()), soft());
  }
  const im = new THREE.InstancedMesh(blobG, blobM[moving ? 1 : 0], n);
  im.renderOrder = 2;
  return im;
}
const S = new THREE.Vector3(),
  T = new THREE.Vector3();
/** Place of the shadow of a vehicle that stands at `m`. */
export function blobAt(k: Model, m: THREE.Matrix4, out: THREE.Matrix4) {
  const [w, , l] = sizeOf(k);
  return out
    .copy(m)
    .multiply(new THREE.Matrix4().makeTranslation(T.set(0, 0.03, 0)))
    .scale(S.set(w, 1, l));
}
/** Paint of ordinary cars, mostly white, silver, grey and black as on any car park. It multiplies a light original. */
export const PAINTS = [
  0xffffff, 0xffffff, 0xffffff, 0xf2f2f2, 0xd2d5d8, 0xd2d5d8, 0xb4b8bc, 0x9a9ea3, 0x777b80, 0x4f5358, 0x46494d,
  0x3a3c40, 0x43597c, 0x8a2a2a, 0x5b6a5c, 0xa39a86,
];

let mat: THREE.MeshStandardMaterial;
/** Painted metal, glass and bare metal in one material, for bridges, masts and small things. */
export function kitMaterial(env: THREE.Texture | null) {
  if (mat) return mat;
  mat = mirrors(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, envMap: env }), 1);
  mat.customProgramCacheKey = () => 'kit';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float kind; flat varying float vKind;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvKind = kind;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying float vKind;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float K = floor(vKind + 0.5), side = step(abs(vWornN.y), 0.5), run = abs(vWornN.x) > 0.5 ? vWornP.z : vWornP.x, px = max(fwidth(run), 0.001);
        if (K == 8.0) {
          // trapezoid sheet, a joint every three metres
          float w = abs(fract(run / 0.3) - 0.5) * 0.3;
          diffuseColor.rgb *= 1.0 - side * 0.3 * (smoothstep(0.05 + px, 0.05, abs(w - 0.085)) * smoothstep(0.14, 0.03, px) + 0.8 * smoothstep(0.02 + px, 0.02, abs(fract(run / 3.0) - 0.5) * 3.0) * min(1.0, 0.03 / px));
        }
        if (K == 1.0) {
          float bar = smoothstep(0.045 + px, 0.045, abs(fract(run / 1.5) - 0.5) * 1.5) * min(1.0, 0.09 / px) * side;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.48, 0.5), bar); K = bar > 0.5 ? 6.0 : 1.0;
        }`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = K == 1.0 ? 0.06 : K == 3.0 ? 0.35 : 0.55;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = K == 3.0 ? 0.8 : 0.0;');
  };
  return worn(mat, { dirt: 1, top: 0.35, flood: 1, where: 'K == 1.0 ? 0.25 : 1.0' });
}
