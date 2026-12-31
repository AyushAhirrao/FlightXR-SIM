// The other pilot, sitting in the free seat. A skinned figure (Microsoft Rocketbox, MIT) posed by code: legs and back once,
// arms every frame so the hands really arrive at the control being worked, eyes and head that look around, a jaw that moves
// while speaking.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buffer, texture } from '../world/assets';

export type CrewLook = 'f' | 'm';
type Side = 'L' | 'R';
const v3 = () => new THREE.Vector3();
const A = v3(),
  B = v3(),
  C = v3(),
  E = v3(),
  P = v3(),
  Q = new THREE.Quaternion(),
  Q2 = new THREE.Quaternion();

export class CrewMember {
  readonly root = new THREE.Group();
  private bones: Record<string, THREE.Bone> = {};
  private model: THREE.Object3D;
  private rest = new Map<THREE.Bone, THREE.Quaternion>();
  private eyeOffset = v3();
  private t = Math.random() * 10;
  private talk = 0;
  private blink = 2;
  private gaze = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
  private reach: { side: Side; to: THREE.Vector3; t: number; hold: number } | null = null;
  private hands: Record<Side, THREE.Vector3> = { L: v3(), R: v3() };
  /** where each hand rests, relative to the eye */
  idle: Record<Side, THREE.Vector3> = { L: v3(), R: v3() };

  static async load(look: CrewLook, env: THREE.Texture) {
    const c = new CrewMember(),
      [glb, body, head, normal] = await Promise.all([
        buffer(`crew/${look}.glb`, false),
        texture(`crew/${look}_body_color.webp`),
        texture(`crew/${look}_head_color.webp`),
        texture(`crew/${look}_body_normal.webp`, { srgb: false }),
      ]);
    // the model keeps the usual texture direction of its format: first row at the bottom
    const g = await new GLTFLoader().parseAsync(glb, ''),
      std = (map: THREE.Texture, roughness: number, normalMap: THREE.Texture | null = null) =>
        new THREE.MeshStandardMaterial({ map, normalMap, roughness, envMap: env, envMapIntensity: 0.85 });
    const mats: Record<string, THREE.Material> = { body: std(body, 0.85, normal), head: std(head, 0.62) };
    c.model = g.scene;
    c.model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if ((o as THREE.Bone).isBone) {
        const b = o as THREE.Bone;
        c.bones[b.name.replace(/^Bip01_?/, '')] = b;
        c.rest.set(b, b.quaternion.clone());
      }
      if (!m.isSkinnedMesh) return;
      const uv = m.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      if (m.name.startsWith('hat') && look === 'f')
        m.visible = false; // off in the cockpit; his hair is not modelled under the cap
      else m.material = mats[m.name.startsWith('body') ? 'body' : 'head'];
      m.frustumCulled = false;
      m.receiveShadow = m.castShadow = true;
    });
    c.root.add(c.model);
    c.model.scale.setScalar(0.01);
    c.model.rotation.y = Math.PI; // faces forward, along -z
    c.headset(env, look === 'f');
    c.root.userData.dyn = true;
    return c;
  }

  /** Aviation headset: band over the hair, two ear cups, boom microphone. */
  private headset(env: THREE.Texture, band: boolean) {
    const dark = new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.5, envMap: env }),
      soft = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.9, envMap: env }),
      g = new THREE.Group(),
      add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
        const o = new THREE.Mesh(geo, m);
        o.position.set(x, y, z);
        g.add(o);
        return o;
      };
    if (band)
      add(new THREE.TorusGeometry(0.092, 0.0075, 10, 30, Math.PI), dark, 0, 0.018, 0).scale.set(0.95, 1.18, 1.5);
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.034, 0.037, 0.026, 22).rotateZ(Math.PI / 2), dark, s * 0.091, 0.002, 0).scale.y =
        1.2;
      add(new THREE.CylinderGeometry(0.034, 0.034, 0.012, 22).rotateZ(Math.PI / 2), soft, s * 0.076, 0.002, 0).scale.y =
        1.2;
    }
    const boom = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.096, -0.012, 0.012),
      new THREE.Vector3(0.09, -0.045, 0.06),
      new THREE.Vector3(0.05, -0.066, 0.108),
      new THREE.Vector3(0.018, -0.07, 0.121),
    ]);
    add(new THREE.TubeGeometry(boom, 16, 0.0022, 6), dark, 0, 0, 0);
    add(new THREE.SphereGeometry(0.0085, 12, 8), soft, 0.016, -0.07, 0.121).scale.x = 1.5;
    // fixed to the head bone, at ear height; model units are centimetres
    this.model.updateMatrixWorld(true);
    const head = this.bones.Head,
      inv = new THREE.Matrix4().copy(head.matrixWorld).invert(),
      eye = this.mid('LEye', 'REye', v3());
    g.scale.setScalar(1);
    g.position.set(0, eye.y - 0.012, eye.z + 0.088);
    g.rotation.y = Math.PI;
    g.updateMatrix();
    g.matrix.premultiply(inv);
    g.matrix.decompose(g.position, g.quaternion, g.scale);
    head.add(g);
  }

  private mid(a: string, b: string, out: THREE.Vector3) {
    out.setFromMatrixPosition(this.bones[a].matrixWorld).add(P.setFromMatrixPosition(this.bones[b].matrixWorld));
    return out.multiplyScalar(0.5);
  }
  /** Turn a bone so that `child` lies in the direction `dir` from it (both in the cabin's axes). */
  private aim(bone: string, child: string, dir: THREE.Vector3) {
    const b = this.bones[bone];
    A.setFromMatrixPosition(b.matrixWorld);
    B.setFromMatrixPosition(this.bones[child].matrixWorld).sub(A).normalize();
    Q.setFromUnitVectors(B, C.copy(dir).normalize());
    b.getWorldQuaternion(Q2).premultiply(Q);
    b.parent.getWorldQuaternion(Q).invert();
    b.quaternion.copy(Q.multiply(Q2));
    b.updateMatrixWorld(true);
  }
  private limb(up: string, low: string, end: string, target: THREE.Vector3, bend: THREE.Vector3) {
    const S = E.setFromMatrixPosition(this.bones[up].matrixWorld).clone(),
      M = v3().setFromMatrixPosition(this.bones[low].matrixWorld),
      T = v3().setFromMatrixPosition(this.bones[end].matrixWorld),
      a = S.distanceTo(M),
      b = M.distanceTo(T),
      d = v3().copy(target).sub(S),
      len = THREE.MathUtils.clamp(d.length(), Math.abs(a - b) + 0.01, (a + b) * 0.995);
    d.normalize();
    const cos = (a * a + len * len - b * b) / (2 * a * len),
      side = v3().copy(bend).addScaledVector(d, -bend.dot(d)).normalize(),
      elbow = v3()
        .copy(d)
        .multiplyScalar(cos)
        .addScaledVector(side, Math.sqrt(Math.max(0, 1 - cos * cos)));
    this.aim(up, low, elbow);
    M.setFromMatrixPosition(this.bones[low].matrixWorld);
    this.aim(low, end, v3().copy(S).addScaledVector(d, len).sub(M));
  }

  /** Sit down with the eyes at `eye` (aircraft frame). `lean`: seat back angle; `feet`: where the feet go, from the eye. */
  sit(cabin: THREE.Object3D, eye: THREE.Vector3, lean: number, feet: THREE.Vector3) {
    // posed on its own, in the cabin's axes
    this.root.removeFromParent();
    this.root.position.set(0, 0, 0);
    this.root.quaternion.identity();
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.root.updateMatrixWorld(true);
    const turn = (n: string, x: number) => {
      const b = this.bones[n];
      b.getWorldQuaternion(Q2).premultiply(Q.setFromAxisAngle(A.set(1, 0, 0), x));
      b.parent.getWorldQuaternion(Q).invert();
      b.quaternion.copy(Q.multiply(Q2));
      b.updateMatrixWorld(true);
    };
    turn('Pelvis', lean);
    turn('Spine1', lean * 0.2);
    turn('Neck', -lean * 0.75);
    turn('Head', -lean * 0.45);
    this.mid('LEye', 'REye', this.eyeOffset);
    this.root.position.copy(eye).sub(this.eyeOffset);
    this.root.updateMatrixWorld(true);
    for (const s of [1, -1]) {
      const n = s > 0 ? 'R' : 'L';
      this.limb(
        `${n}_Thigh`,
        `${n}_Calf`,
        `${n}_Foot`,
        v3()
          .copy(feet)
          .setX(s * Math.abs(feet.x))
          .add(eye),
        v3().set(s * 0.12, 1, -0.4),
      );
      this.aim(`${n}_Foot`, `${n}_Toe0`, v3().set(s * 0.12, -0.25, -1));
      // fingers half closed
      for (let f = 1; f <= 4; f++) for (const k of ['', '1', '2']) this.bones[`${n}_Finger${f}${k}`]?.rotateZ(0.42);
    }
    for (const s of ['L', 'R'] as const) {
      this.hands[s].copy(this.idle[s]).add(eye);
      this.arm(s);
    }
    cabin.add(this.root);
    this.eye = eye.clone();
    for (const n of ['Neck', 'Head', 'MJaw', 'LEye', 'REye', 'LEyeBlinkTop', 'REyeBlinkTop', 'Spine2'])
      this.base[n] = this.bones[n].quaternion.clone();
  }
  private eye = v3();
  private base: Record<string, THREE.Quaternion> = {};

  private arm(s: Side) {
    const out = s === 'R' ? 1 : -1;
    this.limb(`${s}_UpperArm`, `${s}_Forearm`, `${s}_Hand`, this.hands[s], v3().set(out * 0.55, -1, 0.25));
  }

  /** Move a hand to a point (aircraft frame), stay a moment and return. */
  touch(to: THREE.Vector3, hold = 0.7) {
    this.reach = { side: to.x > this.eye.x ? 'R' : 'L', to: to.clone(), t: 0, hold };
  }
  speak(secs: number) {
    this.talk = secs;
  }

  update(dt: number, hold: Partial<Record<Side, THREE.Vector3>> = {}) {
    this.t += dt;
    if (!this.root.parent) return;
    // arms are solved in the cabin's axes: take the cabin's own motion out while doing it
    const cabin = this.root.parent;
    this.root.removeFromParent();
    this.root.updateMatrixWorld(true);
    const ease = (k: number) => k * k * (3 - 2 * k),
      go = 0.75;
    let busy: Side | null = null;
    if (this.reach) {
      const r = this.reach;
      r.t += dt;
      const k = r.t < go ? ease(r.t / go) : r.t < go + r.hold ? 1 : 1 - ease(Math.min(1, (r.t - go - r.hold) / go));
      busy = r.side;
      P.copy(hold[r.side] ?? A.copy(this.idle[r.side]).add(this.eye));
      // the wrist stops short of the control, and the path rises a little
      B.copy(r.to).add(C.set(0, 0.035, 0.075));
      this.hands[r.side].lerpVectors(P, B, k).y += Math.sin(Math.PI * k) * 0.05;
      if (r.t > 2 * go + r.hold) this.reach = null;
    }
    for (const s of ['L', 'R'] as const) {
      if (s !== busy) {
        P.copy(hold[s] ?? A.copy(this.idle[s]).add(this.eye));
        this.hands[s].lerp(P, 1 - Math.exp(-dt * 5));
      }
      this.arm(s);
    }
    // breathing, looking around, blinking, speaking
    const set = (n: string, x: number, y: number, z = 0) => {
      const b = this.bones[n];
      if (!this.base[n]) return;
      b.quaternion.copy(this.base[n]);
      b.updateMatrixWorld(true);
      b.getWorldQuaternion(Q2).premultiply(Q.setFromEuler(new THREE.Euler(x, y, z, 'YXZ')));
      b.parent.getWorldQuaternion(Q).invert();
      b.quaternion.copy(Q.multiply(Q2));
    };
    const g = this.gaze;
    if (this.reach && this.reach.t < go) {
      P.copy(this.reach.to).sub(this.eye);
      g.tx = Math.atan2(-P.x, -P.z);
      g.ty = Math.atan2(P.y, Math.hypot(P.x, P.z));
      g.next = this.t + 1.5;
    } else if (this.t > g.next) {
      const looks: [number, number][] = [
        [0, 0],
        [0, 0],
        [0, -0.42],
        [0.5, 0.02],
        [-0.5, 0.02],
        [0.12, -0.5],
      ];
      [g.tx, g.ty] = looks[Math.floor(Math.random() * looks.length)];
      g.next = this.t + 2 + Math.random() * 4;
    }
    const f = 1 - Math.exp(-dt * 3.2);
    g.x += (THREE.MathUtils.clamp(g.tx, -1, 1) - g.x) * f;
    g.y += (THREE.MathUtils.clamp(g.ty, -0.7, 0.4) - g.y) * f;
    set('Neck', g.y * 0.35, g.x * 0.4);
    set('Head', g.y * 0.5 + Math.sin(this.t * 0.9) * 0.008, g.x * 0.5);
    this.talk = Math.max(0, this.talk - dt);
    const open = this.talk > 0 ? 0.06 + 0.09 * Math.abs(Math.sin(this.t * 11) * Math.sin(this.t * 6.3 + 1)) : 0;
    set('MJaw', -open, 0);
    if ((this.blink -= dt) < -0.13) this.blink = 1.5 + Math.random() * 4;
    this.root.position.y = this.eye.y - this.eyeOffset.y + Math.sin(this.t * 1.5) * 0.0012;
    cabin.add(this.root);
  }
  dispose() {
    this.root.removeFromParent();
  }
}
