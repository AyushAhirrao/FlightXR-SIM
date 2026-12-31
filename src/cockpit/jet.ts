// Assembles the F-22: airframe + cockpit, posed every frame from the flight state.
import * as THREE from 'three';
import { mood } from '../world/mood';
import type { Flight } from '../sim/flight';
import type { Jet } from '../sim/f22';
import type { Aircraft, Pose } from './aircraft';
import { buildJetframe } from './jetframe';
import { buildJetpit } from './jetpit';
import { gearGrip, JET, JET_EYE, jetThrottleGrip } from './layout';
import type { CabinMaterials } from './materials';
import { casts } from './merge';

export function buildJet(shared: CabinMaterials, hands: Aircraft['hands']) {
  // own copies: a little lighter than in a closed cabin, because the canopy lets the sky in all round
  const M = Object.fromEntries(
    Object.entries(shared).map(([k, v]) => [k, (v as THREE.Material).isMaterial ? (v as THREE.Material).clone() : v]),
  ) as unknown as CabinMaterials;
  for (const [k, c] of [
    ['black', 0x26282b],
    ['blackMatt', 0x222427],
    ['gloss', 0x1a1c1e],
    ['pad', 0x34373a],
    ['fabric', 0x4a4f47],
    ['seatDark', 0x5c6156],
  ] as const) {
    const m = M[k] as THREE.MeshStandardMaterial;
    m.color.setHex(c);
    m.envMapIntensity = 1;
  }
  const root = new THREE.Group(),
    rig = new THREE.Group();
  const { ext, glass, parts } = buildJetframe();
  const cabin = buildJetpit(M);
  root.add(ext, cabin.root, glass, rig);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    m.receiveShadow = !mat.transparent;
    m.castShadow = !mat.transparent && casts(m);
  });
  // the skin's shadow pass ignores the cockpit opening, so simple solids under the canopy line cast its shadow
  ext.getObjectByName('skin').castShadow = false;
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  for (const [w, h, d, y, z] of [
    [0.7, 0.4, 2.2, -0.15, -9.0],
    [1.7, 0.4, 4.6, -0.68, -6],
    [2, 1.2, 8, 0.1, 1],
  ]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), unseen);
    b.position.set(0, y, z);
    b.castShadow = true;
    ext.add(b);
  }
  const v = new THREE.Vector3();

  function animate(fl: Flight, p: Pose, t: number, dt: number) {
    const f = fl as Jet,
      c = f.ctl,
      e = f.eff;
    void dt;
    cabin.sides.scale.x = JET.side;
    cabin.stick.rotation.set(p.yokePitch * JET.stickTilt, 0, -p.yokeRoll * JET.stickTilt * JET.side);
    cabin.throttle.position.copy(jetThrottleGrip(c.thr, v)).sub(JET_EYE);
    cabin.throttle.position.x *= JET.side;
    cabin.gear.position.copy(gearGrip(p.gearLever, v)).sub(JET_EYE);
    cabin.gear.position.z -= 0.03;

    // trailing edges: up is negative rotation; tails and nozzles share the pitch demand
    const spoil = e.brake * 0.35;
    parts.stabL.rotation.x = -e.pitch * 0.42 + e.roll * 0.14;
    parts.stabR.rotation.x = -e.pitch * 0.42 - e.roll * 0.14;
    parts.ailL.rotation.x = -e.roll * 0.4 + spoil;
    parts.ailR.rotation.x = -e.roll * 0.4 - spoil;
    parts.flapL.rotation.x = -(e.flap * 0.42 + spoil) - e.roll * 0.12;
    parts.flapR.rotation.x = e.flap * 0.42 + spoil - e.roll * 0.12;
    parts.rudL.rotation.x = e.yaw * 0.45 - e.brake * 0.5;
    parts.rudR.rotation.x = e.yaw * 0.45 + e.brake * 0.5;
    const vec = -e.nozzle * 0.35 * (f.onGround ? 0.25 : 1);
    for (const n of parts.nozzles) n.rotation.x = vec + (n.userData.u as number) * (0.2 - 0.24 * f.burner);
    for (const x of parts.flames) {
      const u = (x.material as THREE.ShaderMaterial).uniforms;
      x.visible = f.burner > 0.02;
      x.rotation.x = vec;
      x.scale.z = 2.5 + 3.5 * f.burner;
      u.k.value = f.burner;
      u.t.value = t;
    }
    const g = f.gearPos,
      swing = THREE.MathUtils.clamp((1 - g) * 1.25, 0, 1);
    for (const l of parts.gear) {
      l.visible = g > 0.02;
      l.rotation[l.userData.axis as 'x' | 'z'] = swing * (l.userData.fold as number);
    }
    for (const d of parts.doors) d.visible = g > 0.02;
    const on = (a: number, w: number) => (t + a) % 1.25 < w;
    parts.strobes.forEach((s) => (s.visible = on(0, 0.05) || on(0.12, 0.05)));
    parts.landing.intensity = (p.lights && g > 0.9 ? 14000 : 0) * (1 - 0.65 * mood.night);
  }
  return { root, rig, ext, cabin, hands, parts, materials: M, animate };
}
export type JetAircraft = ReturnType<typeof buildJet>;
