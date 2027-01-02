// What is there only for the player's own aircraft: green lights along the taxi route, and the tug that pushes it back.
import { ON_TARMAC } from './ground';
import * as THREE from 'three';
import type { Pt } from '../../sim/field';
import { heightAt } from '../terrain';
import { kitReady, single } from './kit';
import { kitMaterial, towBar } from './vehicles';

const N = 40,
  STEP = 9;
/** Green lamps let into the taxiway, lit in front of the aircraft only: "follow the greens". */
export class Greens {
  private im: THREE.InstancedMesh;
  private wait = 0;
  constructor(scene: THREE.Object3D) {
    // a lamp with an arrow-shaped beam on the ground: readable by day, modest at night
    const s = new THREE.Shape();
    for (const [x, y] of [
      [0, 1.1],
      [0.42, 0.25],
      [0.16, 0.34],
      [0.16, -0.75],
      [-0.16, -0.75],
      [-0.16, 0.34],
      [-0.42, 0.25],
    ])
      s.lineTo(x, y);
    const g = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
    this.im = new THREE.InstancedMesh(
      g,
      new THREE.MeshBasicMaterial({
        color: 0x2bff6a,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -7,
        polygonOffsetUnits: ON_TARMAC - 30,
      }),
      N,
    );
    this.im.count = 0;
    this.im.renderOrder = 3;
    this.im.frustumCulled = false;
    scene.add(this.im);
  }
  update(dt: number, path: () => Pt[]) {
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.25;
    const p = path();
    let n = 0,
      d = 0;
    const M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      U = new THREE.Vector3(0, 1, 0);
    for (let i = 1; i < p.length && n < N; i++) {
      const [a, b] = [p[i - 1], p[i]];
      d += Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < STEP) continue;
      d -= STEP;
      const k = 1 - 0.4 * (n / N);
      this.im.setMatrixAt(
        n++,
        M.compose(
          new THREE.Vector3(b[0], heightAt(...b) + 0.1, b[1]),
          Q.setFromAxisAngle(U, -Math.atan2(b[0] - a[0], -(b[1] - a[1]))),
          new THREE.Vector3(k, 1, k),
        ),
      );
    }
    this.im.count = n;
    this.im.instanceMatrix.needsUpdate = true;
  }
}

/** Comes to the nose wheel, pushes, and drives off to the side. */
export class Tug {
  private mesh = new THREE.Group();
  constructor(scene: THREE.Object3D, env: THREE.Texture | null) {
    this.mesh.add(new THREE.Mesh(towBar(), kitMaterial(env)));
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  /** `k`: 1 coupled, 0 gone. */
  update(k: number, at: { p: Pt; hdg: number }) {
    this.mesh.visible = k > 0.01;
    if (!this.mesh.visible) return;
    if (this.mesh.children.length < 2 && kitReady()) this.mesh.add(single('tug'));
    const e = 1 - k * k * (3 - 2 * k),
      // the bar reaches 7.4 m from the middle of the tug to the nose wheel
      ahead = 7.4 + e * 9,
      side = e * 26,
      c = Math.cos(at.hdg),
      s = Math.sin(at.hdg),
      x = at.p[0] + s * ahead + c * side,
      z = at.p[1] - c * ahead + s * side;
    this.mesh.position.set(x, heightAt(x, z) + 0.01, z);
    this.mesh.rotation.y = -at.hdg + Math.PI - e * 1.4;
  }
}
