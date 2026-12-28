import * as THREE from 'three';
import { Sound } from './audio/sound';
import { buildAircraft } from './cockpit/aircraft';
import { buildInstruments, type PanelState } from './cockpit/instruments';
import { buildJet } from './cockpit/jet';
import { EYE, JET, JET_EYE, setSeat } from './cockpit/layout';
import { Menu } from './cockpit/menu';
import { mergeStatic, staticCopy } from './cockpit/merge';
import { Input, type Plane } from './input/input';
import { Jet } from './sim/f22';
import { Flight, type Telemetry } from './sim/flight';
import { onProgress } from './world/assets';
import { CAST_CABIN, CAST_GROUND } from './world/shadows';
import { buildWorld, heightAt, isPaved } from './world/world';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const msgEl = $('msg'),
  ui = $('ui'),
  bar = $('bar'),
  load = $('load'),
  stage = $('stage'),
  btnVR = $<HTMLButtonElement>('btnVR'),
  btnDesktop = $<HTMLButtonElement>('btnDesktop');
const DEBUG = new URLSearchParams(location.search).has('debug');

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
renderer.xr.setFoveation(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// near plane 8 cm: any closer costs depth precision on the mountains
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.08, 90000);

/** Text plane fixed to the view, readable in the headset. */
function headText(w: number, h: number, y: number) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = Math.round((1024 * h) / w);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false, fog: false }),
  );
  m.position.set(0, y, -0.9);
  m.renderOrder = 999;
  m.visible = false;
  camera.add(m);
  return (text: string, color = '#fff', px = 44) => {
    m.visible = !!text;
    if (!text) return;
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.font = `600 ${px}px system-ui, sans-serif`;
    const tw = Math.min(c.width, g.measureText(text).width + 60);
    g.fillStyle = 'rgba(8,10,14,.72)';
    g.beginPath();
    g.roundRect((c.width - tw) / 2, c.height / 2 - px, tw, px * 2, 20);
    g.fill();
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2);
    tex.needsUpdate = true;
  };
}
const headMsg = headText(0.88, 0.132, -0.02),
  headDbg = headText(0.7, 0.06, -0.3);
let msgT = 0;
function banner(text: string, color = '#fff', secs = 4) {
  msgEl.textContent = text;
  msgEl.style.color = color;
  msgEl.style.opacity = '1';
  headMsg(renderer.xr.isPresenting ? text : '', color);
  msgT = secs;
}

type PlaneId = 'c172' | 'f22';
// settings survive a reload; private browsing falls back to memory
const memory: Record<string, string> = {};
function stored(key: string) {
  try {
    return localStorage.getItem(key) ?? memory[key];
  } catch {
    return memory[key];
  }
}
function store(key: string, value: string) {
  memory[key] = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private browsing */
  }
}

// the aircraft can be chosen while everything is still loading
const pick = [...document.querySelectorAll<HTMLButtonElement>('[data-plane]')];
let choice: PlaneId = (new URLSearchParams(location.search).get('plane') ?? stored('plane')) === 'f22' ? 'f22' : 'c172';
let onChoice = (_id: PlaneId) => {};
function showChoice(id: PlaneId) {
  choice = id;
  for (const b of pick) b.setAttribute('aria-pressed', String(b.dataset.plane === id));
}
for (const b of pick)
  b.onclick = () => {
    showChoice(b.dataset.plane as PlaneId);
    onChoice(choice);
  };
showChoice(choice);

async function boot() {
  const progress = (f: number, text: string) => {
    bar.style.transform = `scaleX(${f})`;
    stage.textContent = text;
  };
  /** let the browser paint between two blocking steps */
  const step = (f: number, text: string) => {
    progress(f, text);
    return new Promise((r) => setTimeout(r, 40));
  };
  onProgress((n, total) =>
    progress(
      (0.88 * n) / total,
      `Loading ${Math.floor((100 * n) / total)}% · ${(n / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`,
    ),
  );
  const [world, ac] = await Promise.all([buildWorld(scene, renderer), buildAircraft()]);
  await step(0.9, 'Building cockpit');
  const jet = buildJet(ac.materials, ac.hands);
  scene.add(ac.root, jet.root);
  // material.envMapIntensity only applies to a material's own envMap, not to scene.environment
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
    if (m?.isMeshStandardMaterial) m.envMap = scene.environment;
  });
  const instruments = buildInstruments(ac.cabin.root, ac.materials, ac.cabin.targets);
  const useCabinLight = (o: THREE.Object3D) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
    if (m?.isMeshStandardMaterial) m.envMap = world.cabinEnv;
  };
  ac.cabin.root.traverse(useCabinLight);
  useCabinLight(ac.parts.liner);
  const parked = parkAircraft(ac.ext);
  mergeStatic(ac.ext);
  mergeStatic(ac.cabin.root);
  mergeStatic(jet.ext);
  mergeStatic(jet.cabin.root);
  // who casts a shadow: outside parts on the ground, larger cockpit parts and the hands inside the cabin
  const tag = (o: THREE.Object3D, ground: boolean) =>
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh || !m.castShadow) return;
      m.layers.enable(CAST_CABIN);
      if (ground) m.layers.enable(CAST_GROUND);
    });
  for (const p of [ac, jet]) {
    tag(p.ext, true);
    tag(p.cabin.root, false);
  }
  const menu = new Menu();

  interface Craft extends Plane {
    name: string;
    model: { root: THREE.Object3D; cabin: { root: THREE.Object3D } } & Pick<typeof ac, 'animate'>;
    panel: { update(t: Telemetry, s: PanelState, dt: number): void };
    ranges: number[];
    /** shadow map fit: cabin centre, half size and centre of the whole aircraft */
    shade: [THREE.Vector3, number, THREE.Vector3];
    chaseSpan: number;
  }
  const planes: Record<PlaneId, Craft> = {
    c172: {
      name: 'Cessna 172',
      jet: false,
      ac,
      model: ac,
      flight: new Flight(heightAt, isPaved),
      targets: instruments.targets,
      panel: instruments,
      eye: EYE.clone(),
      chase: [2.2, 12],
      chaseSpan: 12,
      controls: ['yoke', 'throttle', 'mixture', 'flaps', 'trim'],
      ranges: [4, 8, 20],
      shade: [new THREE.Vector3(0, 0.05, -0.2), 7.2, new THREE.Vector3(0, 0, 1.4)],
    },
    f22: {
      name: 'F-22 Raptor',
      jet: true,
      ac: jet,
      model: jet,
      flight: new Jet(heightAt, isPaved),
      targets: jet.cabin.targets,
      panel: jet.cabin,
      eye: JET_EYE,
      chase: [3.6, 25],
      chaseSpan: 25,
      controls: ['yoke', 'throttle', 'gear'],
      ranges: [10, 20, 40],
      shade: [new THREE.Vector3(0, 0.35, -6.5), 10.8, new THREE.Vector3(0, 0, -0.6)],
    },
  };
  for (const p of Object.values(planes)) p.flight.turbulence = 1;
  let frame = 0,
    plane = planes.c172,
    flight = plane.flight;
  await step(0.95, 'Preparing graphics');
  const sound = new Sound();
  const S = { view: 'cockpit', radarRange: 8, time: 0, recenterIn: 0, yaw: 0, pitch: -0.12, frozen: false };

  const last: Record<string, number> = {};
  const input = new Input({
    ...plane,
    renderer,
    camera,
    menu,
    onAction: (id) => {
      const now = performance.now();
      if (now - (last[id] ?? -1e9) < 350) return;
      last[id] = now;
      if (id === 'rwy' || id === 'final') {
        flight.reset(id === 'rwy' ? 'runway' : 'final');
        input.lights = id === 'final';
        menu.toggle(false);
        banner(id === 'rwy' ? 'Runway 07' : 'ILS 07 · 4 miles', '#cfe3ff', 2.5);
      } else if (id === 'view') {
        S.view = S.view === 'cockpit' ? 'chase' : 'cockpit';
        applyView();
      } else if (id === 'center') applyView();
      else if (id === 'menu') menu.toggle();
      else if (id === 'start') flight.start();
      else if (id === 'park') flight.ctl.park = !flight.ctl.park;
      else if (id === 'lights') input.lights = !input.lights;
      else if (id === 'range') {
        const k = plane.ranges;
        S.radarRange = k[(k.indexOf(S.radarRange) + 1) % k.length];
      } else if (id === 'gear' && plane.jet) {
        if (flight.onGround) return;
        flight.ctl.gearDown = !flight.ctl.gearDown;
        banner(flight.ctl.gearDown ? 'GEAR DOWN' : 'GEAR UP', '#cfe3ff', 1.5);
      } else if (id === 'side') swapSides(!swapped());
      else if (id === 'plane') fly(plane === planes.f22 ? 'c172' : 'f22');
    },
  });
  function applyView() {
    if (S.view === 'chase') input.setChase();
    else if (renderer.xr.isPresenting) input.recenter();
    else input.setCockpitDesktop();
  }
  const swapped = () => stored(plane.jet ? 'stick-left' : 'right-seat') === '1';
  /** Jet: exchange stick and throttles. Cessna: move to the other seat. Remembered per aircraft. */
  function swapSides(on: boolean) {
    store(plane.jet ? 'stick-left' : 'right-seat', on ? '1' : '0');
    input.letGo();
    const wasOpen = menu.open;
    if (plane.jet) JET.side = on ? -1 : 1;
    else setSeat(on, plane.eye);
    menu.place(plane.model.cabin.root, plane.eye, plane.jet, on);
    menu.toggle(wasOpen);
    applyView();
  }
  /** Change aircraft: starts on the runway, ready to go. */
  function fly(id: PlaneId) {
    plane = planes[id];
    flight = plane.flight;
    flight.reset('runway');
    for (const p of Object.values(planes)) p.model.root.visible = p === plane;
    plane.ac.rig.add(camera);
    plane.model.cabin.root.add(ac.hands.left, ac.hands.right);
    S.radarRange = plane.ranges[1];
    S.view = 'cockpit';
    input.lights = false;
    input.use(plane);
    swapSides(swapped());
    world.fitShadows(...plane.shade);
    applyView();
    if (frame > 5) showChoice(id);
    if (frame >= 5) store('plane', id);
    if (ui.style.display === 'none') banner(plane.name, '#cfe3ff', 2.5);
  }

  let drag = false;
  const caster = new THREE.Raycaster(),
    toCabin = new THREE.Matrix4();
  const mouse = (e: PointerEvent, click: boolean) => {
    caster.setFromCamera(
      new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
      camera,
    );
    toCabin.copy(plane.model.cabin.root.matrixWorld).invert();
    const r = menu.ray(
      'mouse',
      caster.ray.origin.applyMatrix4(toCabin),
      caster.ray.direction.transformDirection(toCabin),
      click,
    );
    renderer.domElement.style.cursor = r.over ? 'pointer' : '';
    if (r.pressed) input.act(r.pressed);
    return r.over;
  };
  renderer.domElement.addEventListener('pointerdown', (e) => (drag = !mouse(e, true)));
  addEventListener('pointerup', () => (drag = false));
  addEventListener('pointermove', (e) => {
    if (renderer.xr.isPresenting) return;
    if (!drag) return void (menu.open && mouse(e, false));
    S.yaw -= e.movementX * 0.0035;
    S.pitch = THREE.MathUtils.clamp(S.pitch - e.movementY * 0.0035, -1.3, 1.3);
  });
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  btnDesktop.onclick = () => {
    sound.start();
    ui.style.display = 'none';
  };
  const vr = navigator.xr && (await navigator.xr.isSessionSupported('immersive-vr').catch(() => false));
  if (vr) {
    btnVR.onclick = async () => {
      try {
        const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
        renderer.xr.setFramebufferScaleFactor(1);
        await renderer.xr.setSession(session);
        if (session.supportedFrameRates?.includes(72)) await session.updateTargetFrameRate(72).catch(() => {});
        sound.start();
        ui.style.display = 'none';
        S.recenterIn = 20;
        session.addEventListener('end', () => {
          ui.style.display = '';
          applyView();
        });
      } catch (e) {
        banner(`VR: ${(e as Error).message}`, '#f88', 6);
      }
    };
  } else btnVR.textContent = 'No headset';
  // buttons appear once a few frames are on screen, so entering never stalls on shader compilation
  const ready = () => {
    load.remove();
    $('btns').hidden = false;
    btnDesktop.disabled = false;
    btnVR.disabled = !vr;
  };

  const clock = new THREE.Timer(),
    hud = $('hud');
  let dbgT = 0;
  let sticky = '';
  renderer.setAnimationLoop((now) => {
    clock.update(now);
    const dt = THREE.MathUtils.clamp(clock.getDelta(), 0, 0.05),
      t = flight.tel,
      xr = renderer.xr.isPresenting;
    S.time += dt;
    if (!S.frozen) flight.step(dt);
    for (const e of flight.events) {
      if (e.type === 'touchdown') {
        const fpm = Math.round(-e.vs * 196.85);
        banner(`${fpm} fpm`, fpm < 200 ? '#9f9' : fpm < 450 ? '#fd0' : '#f84', 3);
      } else {
        msgT = 0;
        menu.toggle(true);
      }
    }
    input.update(dt);
    plane.model.root.position.copy(flight.pos);
    plane.model.root.quaternion.copy(flight.q);
    plane.model.animate(flight, input, S.time, dt);
    world.update(flight, S.time);
    for (const p of parked) p.visible = p.position.distanceToSquared(flight.pos) < 1.4e6;
    menu.update({ t, running: flight.running, park: flight.ctl.park, lights: input.lights }, dt);
    plane.panel.update(
      t,
      {
        time: S.time,
        park: flight.ctl.park,
        lights: input.lights,
        view: S.view,
        radarRange: S.radarRange,
        flight,
        heightAt,
      },
      dt,
    );
    sound.update(t, flight.running, S.time, plane.jet);

    if (xr) {
      if (S.recenterIn > 0 && --S.recenterIn === 0) input.recenter();
      if (DEBUG && (dbgT += dt) > 0.15) {
        dbgT = 0;
        headDbg(input.debugText, '#9f9', 34);
      }
    } else {
      camera.rotation.set(S.view === 'cockpit' ? S.pitch : S.pitch * 0.6, S.yaw, 0, 'YXZ');
      if (S.view === 'chase') {
        const d = plane.chaseSpan;
        camera.position.set(Math.sin(S.yaw) * d, 0, (Math.cos(S.yaw) - 1) * d);
      } else camera.position.set(0, 0, 0);
      hud.textContent = `${t.ias.toFixed(0)} kt   ${t.altFt.toFixed(0)} ft   ${t.vsFpm.toFixed(0)} fpm   ${(t.power * 100).toFixed(0)}%${plane.jet ? `${t.ab > 0.03 ? ' AB' : ''}   M ${t.mach.toFixed(2)}   ${t.g.toFixed(1)} g   gear ${t.gear > 0.5 ? 'down' : 'up'}` : `   flaps ${t.flapDeg.toFixed(0)}°`}${flight.ctl.park ? '   PARK BRAKE (P)' : ''}`;
    }
    // messages that stay until the situation is resolved
    const want = flight.crashed
      ? `${flight.crashReason}  ·  ${xr ? 'A' : 'R'} to restart`
      : flight.starting > 0
        ? 'Starting…'
        : !flight.running
          ? flight.fuel > 0
            ? `ENGINE OFF  ·  ${xr ? 'X, then START ENGINE' : 'press I'}`
            : 'OUT OF FUEL'
          : Math.max(Math.abs(flight.pos.x), Math.abs(flight.pos.z)) > 36000
            ? 'EDGE OF THE MAP  ·  turn back'
            : '';
    if (msgT > 0) msgT -= dt;
    if (msgT <= 0 && (want !== sticky || msgT > -1)) {
      msgT = -1;
      sticky = want;
      if (want) banner(want, flight.crashed ? '#ff7b6b' : '#ffb95e', -1);
      else {
        msgEl.style.opacity = '0';
        headMsg('');
      }
    }
    // draw both aircraft once behind the loading card, so switching later does not stall
    if (frame === 1) fly('f22');
    if (frame === 5) {
      fly(choice);
      onChoice = fly;
    }
    renderer.render(scene, camera);
    if (frame < 8 && ++frame === 8) ready();
  });
  (window as any).__sim = {
    S,
    input,
    instruments,
    scene,
    camera,
    renderer,
    world,
    menu,
    planes,
    fly,
    get flight() {
      return flight;
    },
    get ac() {
      return plane.model;
    },
  };
}

/** A few parked aircraft on the ramp, reusing the exterior model. */
function parkAircraft(ext: THREE.Object3D) {
  const flat = staticCopy(ext),
    out: THREE.Object3D[] = [];
  for (const [x, z, r] of [
    [-205, 330, 0.4],
    [-219, 318, 0.45],
    [-233, 306, 0.38],
    [-190, 342, 0.42],
  ]) {
    const a = flat.clone();
    a.position.set(x, heightAt(x, z) + 1.29, z);
    a.rotation.set(0.045, r + Math.PI / 2, 0, 'YXZ');
    scene.add(a);
    out.push(a);
  }
  return out;
}

boot().catch((e) => {
  console.error(e);
  msgEl.textContent = `Could not load: ${e.message}`;
  msgEl.style.opacity = '1';
});
