// The aircraft as seen by the rest of the app: airframe + cabin + hands, posed every frame from the flight state.
import * as THREE from 'three';
import { mood } from '../world/mood';
import type { Flight } from '../sim/flight';
import { buildAirframe } from './airframe';
import { buildCabin } from './cabin';
import { loadHands } from './hands';
import { FLAPS, mixtureGrip, SUB_Z, throttleGrip, TRIM, YOKE } from './layout';
import { loadMaterials } from './materials';
import { casts } from './merge';

export interface Pose {
  yokeRoll: number;
  yokePitch: number;
  flapLever: number;
  lights: boolean;
  ext?: { nav: boolean; beacon: boolean; strobe: boolean; taxi: boolean };
  /** 0 = up, 1 = down */
  gearLever: number;
  /** drawn position of stick or yoke, if the autopilot moves it */
  showRoll?: number;
  showPitch?: number;
  /** the copilot is the one flying */
  mateFlies?: boolean;
}

export async function buildAircraft() {
  const M = await loadMaterials();
  const hands = await loadHands();
  const root = new THREE.Group(),
    rig = new THREE.Group();
  const { ext, glass, parts } = buildAirframe(M.vinylMap, M.vinylNormal);
  const cabin = buildCabin(M);
  root.add(ext, cabin.root, glass, rig);
  cabin.root.add(hands.left, hands.right);

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    m.receiveShadow = !mat.transparent;
    m.castShadow ||= !mat.transparent && casts(m);
  });
  // the outer skin (with its window cut-outs) shades the cabin; the liner would only double it
  parts.liner.castShadow = false;
  // the shadow pass must respect the window openings
  const skin = ext.getObjectByName('skin') as THREE.Mesh;
  skin.castShadow = false;
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.02, 1.7),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  );
  roof.position.set(0, 0.7, 0.5);
  roof.castShadow = true;
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 4.2), roof.material);
  belly.position.set(0, -0.45, 0.2);
  belly.castShadow = true;
  belly.scale.set(1, 1, 1);
  ext.add(roof, belly);

  function animate(f: Flight, p: Pose, t: number, dt: number) {
    const c = f.ctl;
    for (const y of cabin.yokes) {
      y.slide.position.z = YOKE.z0 + (p.showPitch ?? p.yokePitch) * YOKE.travel;
      y.wheel.rotation.z = -(p.showRoll ?? p.yokeRoll) * YOKE.rollMax;
      const z1 = y.slide.position.z - 0.02,
        z0 = YOKE.columnZ;
      y.shaft.scale.z = z1 - z0;
      y.shaft.position.set(y.slide.position.x, YOKE.cy, (z0 + z1) / 2);
    }
    throttleGrip(c.thr, cabin.throttle.position);
    mixtureGrip(c.mix, cabin.mixture.position);
    cabin.flap.position.y = FLAPS.y0 - p.flapLever * FLAPS.step;
    cabin.flapInd.position.y = FLAPS.y0 - (f.flapDeg / 10) * FLAPS.step;
    cabin.trim.rotation.x = c.trim * 5;
    cabin.trimInd.position.y = TRIM.y - c.trim * 0.04;
    cabin.park.position.z = SUB_Z + (c.park ? 0.035 : 0);
    const x = p.ext ?? { nav: true, beacon: true, strobe: true, taxi: false };
    for (const [n, v] of [
      ['LAND', p.lights],
      ['TAXI', x.taxi],
      ['NAV', x.nav],
      ['STROBE', x.strobe],
      ['BCN', x.beacon],
    ] as const)
      cabin.rockers[n].rotation.x = v ? -0.22 : 0.22;
    cabin.root.userData.key.rotation.z = f.starting > 0 ? -1.9 : f.running ? -1.35 : 0.3;
    cabin.pedals.forEach((o, i) => (o.position.z = -0.93 + (i % 2 ? -1 : 1) * c.rud * 0.045));
    ((cabin.compass.material as THREE.MeshStandardMaterial).map as THREE.Texture).offset.x =
      1 - f.tel.hdg / 360 - 0.135; // half of the drawn arc

    // exterior
    // trailing edges: flaps down, elevator up for nose up, right aileron up for right roll, rudder towards the turn
    const de = THREE.MathUtils.clamp(c.elev + c.trim, -1, 1);
    parts.elevator.rotation.x = de > 0 ? -de * 0.49 : -de * 0.4;
    parts.rudder.rotation.x = c.rud * 0.28;
    parts.ailR.rotation.x = -c.ail * 0.32;
    parts.ailL.rotation.x = -c.ail * 0.32;
    parts.flapL.rotation.x = -(f.flapDeg * Math.PI) / 180;
    parts.flapR.rotation.x = (f.flapDeg * Math.PI) / 180;
    // above a few turns a second the eye sees a disc; single blades jumping between frames look like a fault
    const fast = THREE.MathUtils.clamp((f.rpm - 120) / 260, 0, 1);
    parts.blades.children.forEach((b, i) => (b.visible = i === 0 || fast < 0.6));
    parts.blades.rotation.z -= Math.min((f.rpm / 60) * Math.PI * 2 * dt, 1.3);
    const u = (parts.blur.material as THREE.ShaderMaterial).uniforms;
    u.o.value = fast * 0.16;
    u.a.value = -t * 5.1;
    const on = (a: number, w: number) => (t + a) % 1.25 < w;
    parts.strobes.forEach((s) => (s.visible = x.strobe && (on(0, 0.05) || on(0.12, 0.05))));
    parts.beacon.visible = x.beacon && t % 1.4 < 0.18;
    parts.navs.forEach((s) => (s.visible = x.nav));
    parts.landing.intensity =
      (p.lights ? 9000 : x.taxi ? 3000 : 0) * (1 - 0.65 * mood.night) * (f.onGround && f.tel.gs < 25 ? 0.35 : 1);
    parts.landingGlow.visible = p.lights || x.taxi;
  }
  return { root, rig, ext, cabin, hands, parts, materials: M, animate };
}
export type Aircraft = Awaited<ReturnType<typeof buildAircraft>>;
