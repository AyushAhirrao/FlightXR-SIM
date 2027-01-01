// Rigged hands (WebXR Input Profiles generic-hand, MIT). The fist closes with the grip; the thumb is separate.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buffer } from '../world/assets';

export interface Hand extends THREE.Group {
  curl(fist: number, thumb?: number, index?: number): void;
  /** index fingertip in hand space while pointing */
  tip: THREE.Vector3;
  /** along the straight fingers and out of the palm, hand space */
  along: THREE.Vector3;
  palm: THREE.Vector3;
}

async function load(side: 'left' | 'right'): Promise<Hand> {
  const gltf = await new GLTFLoader().parseAsync(await buffer(`models/hand_${side}.glb`), '');
  const h = new THREE.Group() as Hand,
    s = side === 'left' ? -1 : 1;
  // the model is authored in controller grip space: fingers -y, thumb -z, palm facing the other hand
  const model = gltf.scene;
  model.position.x = -0.012 * s; // close the gap between palm and handle
  h.add(model);
  // the file stores joints as a flat list (each tracked separately); chain them so fingers bend as one
  model.updateMatrixWorld(true);
  const bone = (n: string) => model.getObjectByName(n);
  for (const f of ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']) {
    let parent = bone('wrist');
    for (const j of ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']) {
      const b = bone(`${f}-${j}`);
      if (!b) continue;
      parent.attach(b);
      parent = b;
    }
  }
  const joints: { b: THREE.Object3D; q: THREE.Quaternion; k: number; f: string }[] = [];
  model.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.material = new THREE.MeshStandardMaterial({ color: 0xc9977b, roughness: 0.62, envMapIntensity: 0.4 });
    }
    const f =
      /^(thumb|index-finger|middle-finger|ring-finger|pinky-finger)-phalanx-(proximal|intermediate|distal)$/.exec(
        o.name,
      );
    if (f)
      joints.push({
        b: o,
        q: o.quaternion.clone(),
        k: f[1] === 'thumb' ? 0.55 : f[2] === 'proximal' ? 1.15 : f[2] === 'intermediate' ? 1.35 : 0.7,
        f: f[1],
      });
  });
  const r = new THREE.Quaternion(),
    X = new THREE.Vector3(1, 0, 0);
  h.curl = (fist, thumb = fist, index = fist) => {
    for (const j of joints)
      j.b.quaternion
        .copy(j.q)
        .multiply(r.setFromAxisAngle(X, -(j.f === 'thumb' ? thumb : j.f === 'index-finger' ? index : fist) * j.k));
  };
  h.curl(0.9, 0.7, 0);
  h.updateMatrixWorld(true);
  h.tip = new THREE.Vector3().setFromMatrixPosition(bone('index-finger-tip').matrixWorld);
  h.curl(0);
  h.updateMatrixWorld(true);
  {
    const at = (n: string) => new THREE.Vector3().setFromMatrixPosition(bone(n).matrixWorld),
      w = at('wrist'),
      k = at('index-finger-phalanx-proximal').sub(at('pinky-finger-phalanx-proximal'));
    h.along = at('middle-finger-phalanx-proximal').sub(w).normalize();
    h.palm = new THREE.Vector3().crossVectors(h.along, k).multiplyScalar(-s).normalize();
  }
  h.curl(0.3);
  h.visible = false;
  return h;
}
export async function loadHands() {
  const [left, right] = await Promise.all([load('left'), load('right')]);
  return { left, right };
}
