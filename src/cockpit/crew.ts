// The other pilot, sitting in the free seat. A skinned figure (Microsoft Rocketbox, MIT) posed by code: legs and back once,
// arms every frame so the hands really arrive at the control being worked, eyes and head that look around, a jaw that moves
// while speaking.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buffer, texture } from '../world/assets';

export type CrewLook = 'f' | 'm';
type Side = 'L' | 'R';
/** How a hand meets a control. */
export type GripKind = 'post' | 'over' | 'pinch' | 'point' | 'rest';
export interface Hold {
  /** the middle of what is held, aircraft frame */
  at: THREE.Vector3;
  grip: GripKind;
  /** direction of an upright grip (stick, yoke horn), if it is not simply up */
  axis?: THREE.Vector3;
}
/**
 * For each: where the fingers point and the palm faces, for the right hand; the contact point along the fingers and out
 * of the palm, m; and how far the fingers and thumb are bent.
 */
const GRIPS: Record<
  GripKind,
  { f: number[]; p: number[]; at: [number, number]; bend: number; index: number; thumb: number }
> = {
  // a fist around something upright
  post: { f: [-0.12, -0.05, -1], p: [-1, 0, 0.1], at: [0.087, 0.037], bend: 0.86, index: 0.74, thumb: -0.12 },
  // a hand laid over a lever or knob from behind, fingers curled round it
  over: { f: [0, -0.22, -1], p: [0, -1, 0.2], at: [0.1, 0.036], bend: 0.66, index: 0.6, thumb: 0.3 },
  // thumb and first finger on something small
  pinch: { f: [-0.1, -0.12, -1], p: [-0.35, -1, 0.1], at: [0.135, 0.034], bend: 0.75, index: 0.55, thumb: 0.35 },
  point: { f: [-0.1, 0.02, -1], p: [-0.3, -1, 0], at: [0.178, 0.004], bend: 1.15, index: 0.05, thumb: 0.5 },
  rest: { f: [-0.22, -0.2, -1], p: [0, -1, 0.15], at: [0, 0], bend: 0.38, index: 0.32, thumb: 0.1 },
};
/** A wrist given directly, in the cabin's axes, with the bend of fingers, first finger and thumb. */
export interface Wrist {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  c: number[];
}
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
  private reach: { side: Side; to: () => Hold; t: number; hold: number; done?: () => void } | null = null;
  /** wrist position and attitude, and finger bend, in the cabin's axes */
  private hands: Record<Side, { p: THREE.Vector3; q: THREE.Quaternion; c: number[] }> = {
    L: { p: v3(), q: new THREE.Quaternion(), c: [0.4, 0.3, 0.1] },
    R: { p: v3(), q: new THREE.Quaternion(), c: [0.4, 0.3, 0.1] },
  };
  /** hand bone attitude when the fingers point along x and the palm faces y of the grip frame */
  private frameOf = { L: new THREE.Quaternion(), R: new THREE.Quaternion() };
  private fingers: { b: THREE.Bone; q: THREE.Quaternion; s: Side; k: number; f: number }[] = [];
  private spine = { q: new THREE.Quaternion(), lean: 0, turn: 0, want: 0, way: new THREE.Vector3(0, 0, -1) };
  /** eye point of the seat, aircraft frame */
  readonly seat = v3();
  /** parts of the head, left out when looking through its eyes */
  private face: THREE.Object3D[] = [];
  private suit = { value: 0 };
  /** her cap stays off in the cockpit */
  private bareHead = false;
  /** the taller of the two: his hips would sink into a deep cushion */
  tall = false;
  /** where each hand rests, relative to the eye */
  idle: Record<Side, THREE.Vector3> = { L: v3(), R: v3() };

  static async load(look: CrewLook, env: THREE.Texture) {
    const c = new CrewMember();
    c.bareHead = look === 'f';
    c.tall = look === 'm';
    const [glb, body, head, normal] = await Promise.all([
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
      if (!m.name.startsWith('body')) c.face.push(m);
      else c.dress(m);
      m.frustumCulled = false;
      m.receiveShadow = m.castShadow = true;
    });
    c.root.add(c.model);
    c.model.scale.setScalar(0.01);
    c.model.rotation.y = Math.PI; // faces forward, along -z
    c.headset(env, look === 'f');
    c.root.userData.dyn = c.root.userData.guest = true;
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
    this.face.push(g);
  }

  /** Cloth is told from skin by the bones it hangs on, so a uniform can become a flight suit. */
  private dress(m: THREE.SkinnedMesh) {
    const g = m.geometry,
      at = g.attributes.skinIndex,
      w = g.attributes.skinWeight,
      bare = m.skeleton.bones.map((b) => /Hand|Finger|Head|Neck|Jaw/.test(b.name)),
      skin = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++)
      for (let k = 0; k < 4; k++) if (bare[at.getComponent(i, k)]) skin[i] += w.getComponent(i, k);
    g.setAttribute('bare', new THREE.BufferAttribute(skin, 1));
    (m.material as THREE.Material).onBeforeCompile = (s) => {
      s.uniforms.uSuit = this.suit;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float bare; varying float vBare;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBare = bare;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSuit; varying float vBare;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float lumC = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.062, 0.072, 0.045) * (0.75 + 1.6 * min(lumC, 0.25)), uSuit * (1.0 - smoothstep(0.5, 0.62, vBare)));`,
        );
    };
  }
  /** Seen from inside there is no head; `suit`: flight suit instead of the airline uniform. */
  look(head: boolean, suit = false) {
    for (const o of this.face) o.visible = head && !(o.name.startsWith('hat') && (suit || this.bareHead));
    this.suit.value = suit ? 1 : 0;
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

  /**
   * Sit down with the eyes at `eye` (aircraft frame). `lean`: seat back angle; `feet`: where the feet go, from the eye; `rise`: how
   * much higher the body sits than that, m.
   */
  sit(cabin: THREE.Object3D, eye: THREE.Vector3, lean: number, feet: THREE.Vector3, rise = 0) {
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
    this.eyeOffset.y -= rise;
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
    }
    this.eye = eye.clone();
    this.spine.q.copy(this.bones.Spine.quaternion);
    this.spine.lean = 0;
    this.measure();
    for (const s of ['L', 'R'] as const) {
      this.goal(s, this.lap(s), this.hands[s]);
      this.arm(s);
    }
    cabin.add(this.root);
    for (const n of ['Neck', 'Head', 'MJaw', 'LEye', 'REye', 'LEyeBlinkTop', 'REyeBlinkTop', 'Spine2'])
      this.base[n] = this.bones[n].quaternion.clone();
  }
  private eye = v3();
  private base: Record<string, THREE.Quaternion> = {};

  /** Directions of the fingers and the palm in each hand bone, taken from the figure itself. */
  private measure() {
    this.fingers = [];
    for (const s of ['L', 'R'] as const) {
      const at = (n: string) => v3().setFromMatrixPosition(this.bones[`${s}_${n}`].matrixWorld),
        h = at('Hand'),
        f = at('Finger2').sub(h).normalize(),
        // across the knuckles, from the little finger to the first
        k = at('Finger1').sub(at('Finger4')).normalize(),
        p = v3()
          .crossVectors(f, k)
          .multiplyScalar(s === 'R' ? -1 : 1)
          .normalize();
      this.frameOf[s]
        .copy(this.basis(f, p, new THREE.Quaternion()))
        .invert()
        .multiply(this.bones[`${s}_Hand`].getWorldQuaternion(new THREE.Quaternion()));
      if (!this.place[s].lengthSq()) this.place[s].copy(this.bones[`${s}_Hand`].position);
      for (let i = 0; i <= 4; i++)
        ['', '1', '2'].forEach((n, j) => {
          const b = this.bones[`${s}_Finger${i}${n}`];
          if (b) this.fingers.push({ b, q: this.rest.get(b).clone(), s, k: i, f: [0.85, 1.05, 0.7][j] });
        });
      const last = at('Finger12').sub(at('Finger11'));
      this.reachOf[s]
        .copy(at('Finger12').add(last.multiplyScalar(0.95)))
        .sub(h)
        .applyQuaternion(this.basis(f, p, new THREE.Quaternion()).invert());
    }
  }
  private place = { L: v3(), R: v3() };
  private basis(f: THREE.Vector3, p: THREE.Vector3, out: THREE.Quaternion) {
    const y = v3().copy(p).addScaledVector(f, -p.dot(f)).normalize();
    return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, y, v3().crossVectors(f, y)));
  }
  private lap(s: Side): Hold {
    return { at: v3().copy(this.idle[s]).add(this.eye), grip: 'rest' };
  }
  /** Where the wrist has to be, and how it is turned, for a hand to hold something. */
  private goal(s: Side, h: Hold, out: { p: THREE.Vector3; q: THREE.Quaternion; c: number[] }) {
    const g = GRIPS[h.grip],
      m = s === 'R' ? 1 : -1,
      f = v3()
        .set(g.f[0] * m, g.f[1], g.f[2])
        .normalize(),
      p = v3().set(g.p[0] * m, g.p[1], g.p[2]);
    if (h.axis) {
      const q = Q.setFromUnitVectors(v3().set(0, 1, 0), h.axis);
      f.applyQuaternion(q);
      p.applyQuaternion(q);
    }
    p.addScaledVector(f, -p.dot(f)).normalize();
    this.basis(f, p, out.q).multiply(this.frameOf[s]);
    out.p.copy(h.at).addScaledVector(f, -g.at[0]).addScaledVector(p, -g.at[1]);
    out.c = [g.bend, g.index, g.thumb];
  }

  /** Distance from the shoulder to a wrist position, in lengths of the arm. */
  private short(s: Side, to: THREE.Vector3) {
    const at = (n: string) => v3().setFromMatrixPosition(this.bones[`${s}_${n}`].matrixWorld),
      S = at('UpperArm'),
      M = at('Forearm');
    return S.distanceTo(to) / ((S.distanceTo(M) + M.distanceTo(at('Hand'))) * 0.985);
  }
  private arm(s: Side, exact = false) {
    const out = s === 'R' ? 1 : -1,
      h = this.hands[s];
    // the wrist back where it belongs, before the arm is measured
    const upper = this.bones[`${s}_UpperArm`],
      wrist = this.bones[`${s}_Hand`];
    wrist.position.copy(this.place[s]);
    upper.scale.setScalar(1);
    wrist.scale.setScalar(1);
    upper.updateMatrixWorld(true);
    // nobody has arms of exactly the right length: a little longer as a whole, never stretched at the wrist
    const k = THREE.MathUtils.clamp(this.short(s, h.p), 1, exact ? 1.4 : 1.25);
    if (k > 1) {
      upper.scale.setScalar(k);
      wrist.scale.setScalar(1 / k);
      upper.updateMatrixWorld(true);
    }
    this.limb(`${s}_UpperArm`, `${s}_Forearm`, `${s}_Hand`, h.p, v3().set(out * 0.55, -1, 0.25));
    const fore = this.bones[`${s}_Forearm`],
      hand = this.bones[`${s}_Hand`];
    // the forearm takes half of the wrist's roll, as bones do
    const want = Q.copy(h.q).multiply(Q2.copy(hand.getWorldQuaternion(new THREE.Quaternion())).invert()),
      ax = v3().setFromMatrixPosition(hand.matrixWorld).sub(E.setFromMatrixPosition(fore.matrixWorld)).normalize(),
      roll = 2 * Math.atan2(want.x * ax.x + want.y * ax.y + want.z * ax.z, want.w),
      half = new THREE.Quaternion().setFromAxisAngle(ax, Math.atan2(Math.sin(roll), Math.cos(roll)) * 0.5);
    fore.getWorldQuaternion(Q2).premultiply(half);
    fore.quaternion.copy(fore.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(Q2));
    fore.updateMatrixWorld(true);
    hand.position.copy(this.place[s]);
    if (exact) {
      fore.updateMatrixWorld(true);
      hand.position.copy(fore.worldToLocal(v3().copy(h.p)));
    }
    hand.quaternion.copy(fore.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(h.q));
    for (const j of this.fingers) {
      if (j.s !== s) continue;
      const bend = j.k === 0 ? h.c[2] : j.k === 1 ? h.c[1] : h.c[0];
      j.b.quaternion.copy(j.q);
      j.b.rotateZ(bend * j.f);
    }
    hand.updateMatrixWorld(true);
    this.miss[s] = A.setFromMatrixPosition(hand.matrixWorld).distanceTo(h.p);
  }

  /** Move a hand to a control, work it (`done` runs when the hand is there), and return. The control may be moving. */
  touch(to: () => Hold, done?: () => void, hold = 0.9) {
    this.reach?.done?.();
    this.reach = { side: to().at.x > this.eye.x ? 'R' : 'L', to, t: 0, hold, done };
  }
  speak(secs: number) {
    this.talk = secs;
  }

  /** How far each wrist is from where it should be, m: more than a centimetre means the arm is too short. */
  readonly miss: Record<Side, number> = { L: 0, R: 0 };

  private bow(lean: number, turn: number) {
    const b = this.bones.Spine;
    b.quaternion.copy(this.spine.q);
    b.updateMatrixWorld(true);
    b.getWorldQuaternion(Q2).premultiply(
      Q.setFromAxisAngle(A.set(0, 1, 0).cross(this.spine.way), lean).multiply(
        new THREE.Quaternion().setFromAxisAngle(B.set(0, 1, 0), turn),
      ),
    );
    b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(Q2));
    b.updateMatrixWorld(true);
  }
  private twistFor(lean: number, s: Side) {
    return lean * 0.85 * Math.max(0, -this.spine.way.z) * (s === 'L' ? -1 : 1);
  }
  /** Find how far to lean so that the arm reaches a wrist position; gets there in a few frames. */
  private stretch(s: Side, to: THREE.Vector3, most = 0.6) {
    const at = (n: string) => v3().setFromMatrixPosition(this.bones[`${s}_${n}`].matrixWorld),
      w = this.spine;
    // towards the control, but never backwards
    const from = at('UpperArm');
    w.way
      .lerp(
        v3()
          .set(to.x - from.x, 0, Math.min(-0.12, to.z - from.z))
          .normalize(),
        0.2,
      )
      .normalize();
    this.bow(w.want, this.twistFor(w.want, s));
    const S = at('UpperArm'),
      E1 = at('Forearm'),
      arm = S.distanceTo(E1) + E1.distanceTo(at('Hand')),
      need = S.distanceTo(to) - arm * 0.97;
    w.want = THREE.MathUtils.clamp(w.want + need * 1.2, 0, most);
  }

  update(dt: number, hold: Partial<Record<Side, Hold>> = {}) {
    this.t += dt;
    if (!this.root.parent) return;
    // arms are solved in the cabin's axes: take the cabin's own motion out while doing it
    const cabin = this.root.parent;
    this.root.removeFromParent();
    this.root.updateMatrixWorld(true);
    const ease = (k: number) => k * k * (3 - 2 * k),
      go = 0.75,
      A1 = { p: v3(), q: new THREE.Quaternion(), c: [0, 0, 0] },
      B1 = { p: v3(), q: new THREE.Quaternion(), c: [0, 0, 0] };
    let busy: Side | null = null,
      side: Side = 'R',
      lean = 0;
    if (this.reach) {
      const r = this.reach;
      r.t += dt;
      if (r.t >= go && r.done) {
        r.done();
        r.done = undefined;
      }
      const k = r.t < go ? ease(r.t / go) : r.t < go + r.hold ? 1 : 1 - ease(Math.min(1, (r.t - go - r.hold) / go)),
        h = this.hands[r.side];
      busy = r.side;
      this.goal(r.side, hold[r.side] ?? this.lap(r.side), A1);
      this.goal(r.side, r.to(), B1);
      h.p.lerpVectors(A1.p, B1.p, k).y += Math.sin(Math.PI * k) * 0.06;
      h.q.slerpQuaternions(A1.q, B1.q, k);
      // the hand opens on the way and closes on the control
      const open = Math.sin(Math.PI * k) * 0.5;
      h.c = A1.c.map((c, i) => Math.max(0.05, c + (B1.c[i] - c) * k - open));
      // lean forward and turn the shoulder in when the arm alone is too short
      this.stretch(r.side, B1.p);
      lean = this.spine.want * k;
      side = r.side;
      if (r.t > 2 * go + r.hold) this.reach = null;
    }
    if (!busy) {
      // lean for the hand that has the longer way: the other one reaches its control anyway
      this.bow(0, 0);
      const s = (['L', 'R'] as const)
        .filter((q) => hold[q])
        .map((q) => {
          this.goal(q, hold[q], B1);
          return { q, far: A.setFromMatrixPosition(this.bones[`${q}_UpperArm`].matrixWorld).distanceTo(B1.p) };
        })
        .sort((a, b) => b.far - a.far)[0]?.q;
      if (s) {
        this.goal(s, hold[s], A1);
        // kept up for minutes: the back stays nearly straight
        this.stretch(s, A1.p, 0.24);
        lean = this.spine.want;
        side = s;
      }
    }
    const soft = 1 - Math.exp(-dt * (busy ? 14 : 4));
    this.spine.lean += (lean - this.spine.lean) * soft;
    this.spine.turn += (this.twistFor(lean, side) - this.spine.turn) * soft;
    this.bow(this.spine.lean, this.spine.turn);
    for (const s of ['L', 'R'] as const) {
      if (s !== busy) {
        const h = this.hands[s],
          k = 1 - Math.exp(-dt * (hold[s] ? 14 : 5));
        this.goal(s, hold[s] ?? this.lap(s), A1);
        h.p.lerp(A1.p, k);
        h.q.slerp(A1.q, k);
        h.c = h.c.map((c, i) => c + (A1.c[i] - c) * k);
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
      P.copy(this.reach.to().at).sub(this.eye);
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
  /** Wrist for a hand drawn elsewhere: `f` along its fingers, `n` out of its palm, `tip` where the first finger ends. */
  wrist(s: Side, f: THREE.Vector3, n: THREE.Vector3, tip: THREE.Vector3, c: number[], out: Wrist) {
    this.basis(f, v3().copy(n).addScaledVector(f, -n.dot(f)).normalize(), out.q);
    // the pointing finger of this figure, measured once, in the axes of its hand
    out.p.copy(this.reachOf[s]).applyQuaternion(out.q).negate().add(tip);
    out.q.multiply(this.frameOf[s]);
    out.c = c;
  }
  /** from the wrist to the tip of the stretched first finger, in the axes fingers, palm, across */
  private reachOf = { L: v3(), R: v3() };
  private from: Record<Side, { was: string; k: number; p: THREE.Vector3; q: THREE.Quaternion }> = {
    L: { was: '', k: 1, p: v3(), q: new THREE.Quaternion() },
    R: { was: '', k: 1, p: v3(), q: new THREE.Quaternion() },
  };

  /**
   * The player's own body: the back follows the head, each hand is where the controller or the held lever is, and the arm
   * joins them. Arms that are a little too short grow at the wrist, under the cuff.
   */
  follow(dt: number, hands: Partial<Record<Side, Wrist | Hold>>, head: THREE.Vector3) {
    if (!this.root.parent) return;
    const cabin = this.root.parent;
    this.root.removeFromParent();
    const d = v3().copy(head).sub(this.eye),
      flat = Math.hypot(d.x, d.z),
      w = this.spine;
    if (flat > 0.02) w.way.set(d.x / flat, 0, d.z / flat);
    w.lean += (THREE.MathUtils.clamp(flat / 0.62, 0, 0.85) - w.lean) * (1 - Math.exp(-dt * 12));
    this.root.position.copy(this.eye).sub(this.eyeOffset);
    this.root.position.y += THREE.MathUtils.clamp(d.y + flat * flat * 0.7, -0.3, 0.12);
    this.root.updateMatrixWorld(true);
    // what the arms cannot reach, the shoulders help with a little, as long as the head stays where it is
    this.bow(w.lean + w.want, 0);
    const G: Wrist = { p: v3(), q: new THREE.Quaternion(), c: [0, 0, 0] };
    let far = 0;
    for (const s of ['L', 'R'] as const) {
      const to = hands[s] ?? this.lap(s),
        h = this.hands[s],
        b = this.from[s],
        kind = 'p' in to ? 'free' : to.grip;
      if ('p' in to) {
        G.p.copy(to.p);
        G.q.copy(to.q);
        G.c = to.c;
      } else this.goal(s, to, G);
      // from one thing to the next in a short, smooth movement
      if (b.was !== kind) {
        b.was = kind;
        b.k = 0;
        b.p.copy(h.p);
        b.q.copy(h.q);
      }
      b.k = Math.min(1, b.k + dt / (kind === 'rest' ? 0.5 : 0.16));
      const e = b.k * b.k * (3 - 2 * b.k),
        soft = 1 - Math.exp(-dt * 20);
      h.p.lerpVectors(b.p, G.p, e);
      h.q.slerpQuaternions(b.q, G.q, e);
      h.c = h.c.map((c, i) => c + (G.c[i] - c) * soft);
      far = Math.max(far, this.short(s, h.p));
      this.arm(s, true);
    }
    w.want = THREE.MathUtils.clamp(w.want + (far - 1) * dt * 4, 0, 0.16);
    cabin.add(this.root);
  }
  dispose() {
    this.reach?.done?.();
    this.reach = null;
    this.root.removeFromParent();
  }
}
