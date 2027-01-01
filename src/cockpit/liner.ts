// Assembles the A320: airframe + flight deck, posed every frame from the flight state.
import * as THREE from 'three';
import type { Airliner } from '../sim/a320';
import { CONF } from '../sim/a320';
import type { Flight } from '../sim/flight';
import type { Aircraft, Pose } from './aircraft';
import { DECK, deckFlapsGrip, deckGearGrip, JET, LINER, spoilerGrip, thrustAngle } from './layout';
import { buildLinerframe } from './linerframe';
import { buildLinerpit } from './linerpit';
import type { CabinMaterials } from './materials';
import { casts } from './merge';

const D = Math.PI / 180;

export function buildLiner(shared: CabinMaterials, hands: Aircraft['hands']) {
  const M = Object.fromEntries(
    Object.entries(shared).map(([k, v]) => [k, (v as THREE.Material).isMaterial ? (v as THREE.Material).clone() : v]),
  ) as unknown as CabinMaterials;
  for (const [k, c] of [
    ['black', 0x1c1f21],
    ['blackMatt', 0x1a1c1e],
    ['pad', 0x2a2e31],
  ] as const)
    (M[k] as THREE.MeshStandardMaterial).color.setHex(c);
  // large windows all round: a bright room
  for (const m of Object.values(M) as THREE.MeshStandardMaterial[]) if (m.isMaterial) m.envMapIntensity *= 1.75;
  const root = new THREE.Group(),
    rig = new THREE.Group();
  const { ext, glass, parts } = buildLinerframe();
  const cabin = buildLinerpit(M);
  root.add(ext, cabin.root, glass, rig);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    m.receiveShadow = !mat.transparent;
    m.castShadow = !mat.transparent && casts(m);
  });
  // the skin's shadow pass would ignore the windows: solids stand in for the body, and a roof shades the flight deck
  ext.getObjectByName('skin').castShadow = false;
  ext.getObjectByName('skin').receiveShadow = false; // the solids below would print their outlines on it
  for (const o of [parts.liner, ...parts.trims]) {
    o.castShadow = false;
    o.receiveShadow = o !== parts.trims[1];
  }
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const solid = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(g, unseen);
    b.position.set(x, y, z);
    b.castShadow = true;
    ext.add(b);
  };
  solid(new THREE.CylinderGeometry(1.95, 1.95, 21, 20).rotateX(Math.PI / 2), 0, 0, -1.8 + 0.2);
  solid(new THREE.CylinderGeometry(0.2, 1.9, 12, 16).rotateX(Math.PI / 2), 0, 0.5, 14.8);
  solid(new THREE.BoxGeometry(2.3, 0.06, 1.75), 0, 1.5, -12.85);
  solid(new THREE.BoxGeometry(2.4, 1.0, 2.6), 0, -0.9, -13.6);
  const v = new THREE.Vector3();

  function animate(fl: Flight, p: Pose, t: number, dt: number) {
    const f = fl as Airliner,
      c = f.ctl,
      e = f.eff,
      s = f.sys;
    // cockpit
    cabin.sticks.forEach((g, i) => {
      const mine = ((i ? 1 : -1) === LINER.side) !== !!p.mateFlies ? 1 : 0;
      g.rotation.set(
        (p.showPitch ?? p.yokePitch) * JET.stickTilt * mine,
        0,
        -(p.showRoll ?? p.yokeRoll) * JET.stickTilt * mine,
      );
    });
    cabin.levers.rotation.x = -thrustAngle(c.thr, c.rev);
    cabin.flaps.position.copy(deckFlapsGrip(p.flapLever, v)).sub(DECK);
    cabin.spoiler.position.copy(spoilerGrip(c.spoiler, v)).sub(DECK);
    cabin.gear.position.copy(deckGearGrip(p.gearLever, v)).sub(DECK);
    cabin.gear.position.z -= 0.03;

    // control surfaces: trailing edge up is a negative turn; the left-hand hinges run the other way for flaps
    parts.ail[0].rotation.x = -e.roll * 0.4;
    parts.ail[1].rotation.x = -e.roll * 0.4;
    parts.elev[0].rotation.x = e.pitch * 0.5;
    parts.elev[1].rotation.x = -e.pitch * 0.5;
    parts.rudder.rotation.x = e.yaw * 0.42;
    const i = Math.min(3, Math.floor(f.conf)),
      k = f.conf - i,
      flap = (CONF[i].flap + (CONF[i + 1].flap - CONF[i].flap) * k) * D,
      slat = (CONF[i].slat + (CONF[i + 1].slat - CONF[i].slat) * k) * D;
    parts.flaps.forEach((o, n) => (o.rotation.x = (n < 2 ? -1 : 1) * flap));
    parts.slats.forEach((o, n) => (o.rotation.x = (n < 2 ? 1 : -1) * slat * 0.8));
    parts.spoilers.forEach((o, n) => {
      const left = n < 4,
        roll = Math.max(0, (left ? -e.roll : e.roll) - 0.25) * 0.5;
      o.rotation.x = (left ? 1 : -1) * Math.min(0.85, f.spoil * 0.85 + roll);
    });
    parts.fans.forEach((o, n) => (o.rotation.z -= Math.min(1.2, s.eng[n].n1 * 0.5 * dt)));
    parts.sleeves.forEach((o) => (o.position.z = 11.7 - 16.4 + f.revPos * 0.55));
    const g = f.gearPos,
      swing = THREE.MathUtils.clamp((1 - g) * 1.25, 0, 1);
    for (const l of parts.gear) {
      l.visible = g > 0.02;
      l.rotation[l.userData.axis as 'x' | 'z'] = swing * (l.userData.fold as number);
    }
    for (const d of parts.doors) d.visible = g > 0.02;

    // lights follow the overhead switches
    const on = (a: number, w: number) => (t + a) % 1.15 < w,
      strobe = s.dc && (s.sw.strobe === 2 || (s.sw.strobe === 1 && !f.onGround));
    parts.strobes.forEach((o) => (o.visible = strobe && (on(0, 0.05) || on(0.13, 0.05))));
    parts.beacons.forEach((o) => (o.visible = !!(s.dc && s.sw.beacon) && t % 1.1 < 0.14));
    parts.navs.forEach((o) => (o.visible = !!(s.dc && s.sw.nav)));
    const land = s.ac ? (s.sw.landL + s.sw.landR) * 1700 + (g > 0.9 ? s.sw.nose * 600 : 0) : 0;
    // near walls and other aircraft only the taxi light is right
    parts.landing[0].intensity = land * (f.onGround && f.tel.gs < 40 ? 0.22 : 1);
  }
  return { root, rig, ext, cabin, hands, parts, materials: M, animate };
}
export type LinerAircraft = ReturnType<typeof buildLiner>;
