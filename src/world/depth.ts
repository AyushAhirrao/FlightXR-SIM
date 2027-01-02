// Two depth ranges in one picture. A cockpit needs a near limit of a few centimetres, mountains need one of many metres: with one
// range for both, surfaces a kilometre away cannot be told apart if they are less than a metre from each other, and take turns
// in front of each other. That was the flicker on runways, shores and ridges. So the own aircraft gets the front part of the depth
// buffer and the world the rest, each with limits that suit it. Nothing of the world is ever in front of the cockpit, and depth
// stays linear over every triangle, so it costs nothing.
import * as THREE from 'three';

/** share of the depth buffer, -1..1: in front of SPLIT our own aircraft, behind it the world */
export const SPLIT = -0.5;
const OWN_NEAR = 0.08,
  OWN_FAR = 120,
  FAR = 90000;

/** Depth = a + b / distance: 2 numbers that put `near` at `from` and `far` at `to`. */
export function range(near: number, far: number, from: number, to: number): [number, number] {
  const b = (from - to) / (1 / near - 1 / far);
  return [to - b / far, b];
}
const [A, B] = range(OWN_NEAR, OWN_FAR, -1, SPLIT);
/** The world's near limit, m: on the ground people stand close by, higher up there is nothing for a long way. */
export const worldNear = (agl: number, onGround: boolean) =>
  onGround ? 0.7 : THREE.MathUtils.clamp(0.7 + (agl - 12) * 0.1, 0.7, 40);

/** Marks a camera that uses both ranges: a term of its matrix that is otherwise zero, far too small to move anything. */
const MARK = 1e-20;

let patched = false;
/** Must run before any material is compiled. Shaders of our own say `#include <own_depth>` after gl_Position. */
export function depthRanges() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.own_depth = `
  #ifdef OWN_DEPTH
    if ( projectionMatrix[0][2] > 0.0 ) gl_Position.z = ${A.toFixed(9)} * gl_Position.w + ${B.toFixed(9)};
  #endif`;
  C.project_vertex += C.own_depth;
}

/** Everything in here belongs to our own aircraft. May be called again after something was added. */
export function ownDepth(o: THREE.Object3D) {
  o.traverse((c) => {
    for (const m of [(c as THREE.Mesh).material ?? []].flat()) {
      if (m.defines && 'OWN_DEPTH' in m.defines) continue;
      m.defines = { ...m.defines, OWN_DEPTH: '' };
      m.needsUpdate = true;
    }
  });
}

/** Write both ranges into a camera's matrix. Side to side nothing changes. */
export function splitMatrix(m: THREE.Matrix4, near: number) {
  const [a, b] = range(near, FAR, SPLIT, 1),
    e = m.elements;
  e[2] = MARK;
  e[10] = -a;
  e[14] = b;
}

/**
 * Applies the ranges to the eyes of the player and to no other camera. three.js sorts out what is in view with the ordinary
 * matrices first; the first thing that is drawn then changes them, for each eye.
 */
export class DepthRanges {
  near = 0.7;
  /** seen from outside one range is enough */
  split = true;
  private was = new Map<THREE.Camera, number[]>();
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    const first = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    first.name = 'depth';
    first.frustumCulled = false;
    first.renderOrder = -1e6;
    first.onBeforeRender = (_r, _s, c) => {
      const eye = renderer.xr.isPresenting
        ? (renderer.xr.getCamera().cameras as THREE.Camera[]).includes(c)
        : c === camera;
      if (!eye || this.was.has(c)) return;
      const e = c.projectionMatrix.elements;
      this.was.set(c, [e[2], e[10], e[14]]);
      if (this.split) splitMatrix(c.projectionMatrix, this.near);
      else {
        const [a, b] = range(this.near, FAR, -1, 1);
        e[10] = -a;
        e[14] = b;
      }
    };
    scene.add(first);
    scene.onAfterRender = () => {
      for (const [c, [x, y, z]] of this.was) {
        const e = c.projectionMatrix.elements;
        e[2] = x;
        e[10] = y;
        e[14] = z;
      }
      this.was.clear();
    };
  }
}
