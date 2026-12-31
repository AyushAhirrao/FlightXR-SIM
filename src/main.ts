import * as THREE from 'three';
import { fetchBank } from './audio/bank';
import { Sound } from './audio/sound';
import { buildAircraft } from './cockpit/aircraft';
import { Alerts } from './sim/alerts';
import { buildInstruments, type PanelState } from './cockpit/instruments';
import { buildJet } from './cockpit/jet';
import { buildLiner } from './cockpit/liner';
import { captureRoom } from './cockpit/glass';
import { DECK, deckEye, EYE, JET, JET_EYE, LINER, setSeat } from './cockpit/layout';
import { Guide } from './cockpit/guide';
import { type Kind, Menu, NEXT } from './cockpit/menu';
import type { Touch } from './cockpit/panel';
import { GuideCard, PointerLabels } from './cockpit/pointer';
import { mergeStatic, staticCopy } from './cockpit/merge';
import { Input, type Plane } from './input/input';
import { A320, Airliner } from './sim/a320';
import { Jet } from './sim/f22';
import { Flight, type Telemetry } from './sim/flight';
import { type AirportId, AIRPORTS, frame, RWY, useAirport } from './sim/places';
import type { SwitchId } from './sim/systems';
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

type PlaneId = Kind;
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
const asked = new URLSearchParams(location.search).get('plane') ?? stored('plane');
let choice: PlaneId = asked === 'f22' || asked === 'a320' ? asked : 'c172';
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

// where to fly; another region needs its scenery loaded, so it reloads the page
const places = [...document.querySelectorAll<HTMLButtonElement>('[data-airport]')];
const wantAirport = new URLSearchParams(location.search).get('airport') ?? stored('airport');
useAirport(wantAirport && wantAirport in AIRPORTS ? (wantAirport as AirportId) : 'ksba');
let onAirport = () => {};
function goTo(id: AirportId) {
  store('airport', id);
  if (AIRPORTS[id].region !== frame.region) {
    const u = new URL(location.href);
    u.searchParams.set('airport', id);
    u.searchParams.set('plane', choice);
    location.href = u.href;
    return;
  }
  useAirport(id);
  showAirport();
  onAirport();
}
function showAirport() {
  for (const b of places) b.setAttribute('aria-pressed', String(b.dataset.airport === RWY.airport));
}
for (const b of places) b.onclick = () => goTo(b.dataset.airport as AirportId);
showAirport();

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
  const liner = buildLiner(ac.materials, ac.hands);
  scene.add(ac.root, jet.root, liner.root);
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
  jet.cabin.root.traverse(useCabinLight);
  liner.cabin.root.traverse(useCabinLight);
  useCabinLight(liner.parts.liner);
  const parked = frame.region === 'ksba' ? parkAircraft(ac.ext) : [];
  mergeStatic(ac.ext);
  mergeStatic(ac.cabin.root);
  mergeStatic(jet.ext);
  mergeStatic(jet.cabin.root);
  mergeStatic(liner.ext);
  mergeStatic(liner.cabin.root);
  // who casts a shadow: outside parts on the ground, larger cockpit parts and the hands inside the cabin
  const tag = (o: THREE.Object3D, ground: boolean) =>
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh || !m.castShadow) return;
      m.layers.enable(CAST_CABIN);
      if (ground) m.layers.enable(CAST_GROUND);
    });
  for (const p of [ac, jet, liner]) {
    tag(p.ext, true);
    tag(p.cabin.root, false);
  }
  const menu = new Menu(),
    guide = new Guide(),
    panels = [menu, guide];
  const labels = new PointerLabels();

  interface Craft extends Plane {
    name: string;
    model: { root: THREE.Object3D; cabin: { root: THREE.Object3D } } & Pick<typeof ac, 'animate'>;
    panel: { update(t: Telemetry, s: PanelState, dt: number): void };
    ranges: number[];
    /** shadow map fit: cabin centre, half size and centre of the whole aircraft */
    shade: [THREE.Vector3, number, THREE.Vector3, number?];
    chaseSpan: number;
  }
  const planes = {} as Record<PlaneId, Craft>;
  Object.assign(planes, {
    c172: {
      name: 'Cessna 172',
      jet: false,
      liner: false,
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
      liner: false,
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
  } satisfies Partial<Record<PlaneId, Craft>>);
  planes.a320 = {
    name: 'Airbus A320',
    jet: true,
    liner: true,
    ac: liner,
    model: liner,
    flight: new Airliner(heightAt, isPaved),
    targets: liner.cabin.targets,
    panel: liner.cabin,
    eye: deckEye(new THREE.Vector3()),
    chase: [7, 56],
    chaseSpan: 56,
    controls: ['yoke', 'throttle', 'flaps', 'spoiler', 'gear'],
    ranges: [10, 20, 40],
    shade: [DECK.clone().add(new THREE.Vector3(0, -0.1, -0.2)), 21, new THREE.Vector3(0, 0.5, 0.5), 1.55],
  };
  const cards = new GuideCard((['c172', 'f22', 'a320'] as const).map((k) => planes[k].targets));
  for (const p of Object.values(planes)) p.flight.turbulence = 1;
  let wanted = choice;
  let ticks = 0,
    plane = planes.c172,
    flight = plane.flight;
  await step(0.95, 'Preparing graphics');
  const sound = new Sound(),
    alerts = new Alerts(),
    turnIn = new THREE.Quaternion(),
    look = new THREE.Vector3(),
    up = new THREE.Vector3();
  sound.muted = stored('muted') === '1';
  const S = { view: 'cockpit', radarRange: 8, time: 0, recenterIn: 0, yaw: 0, pitch: -0.12, frozen: false };

  const last: Record<string, number> = {};
  const input = new Input({
    ...plane,
    renderer,
    camera,
    panels,
    onTurn: (id, by) => {
      sound.click(id);
      const a = (flight as Airliner).ap,
        k = id.slice(5);
      if (k === 'spd') a.spd = THREE.MathUtils.clamp(a.spd + by, 100, 350);
      if (k === 'hdg') {
        a.hdg = (((a.hdg + by) % 360) + 360) % 360;
        if (a.lat === 'LOC') a.lat = 'HDG';
      }
      if (k === 'alt') {
        a.alt = THREE.MathUtils.clamp(a.alt + by * 100, 100, 39000);
        if (a.on && a.ver === 'ALT' && Math.abs(a.alt - flight.tel.altFt) > 250) {
          a.ver = 'VS';
          a.vs = a.alt > flight.tel.altFt ? 1800 : -1200;
        }
      }
      if (k === 'vs') {
        a.vs = THREE.MathUtils.clamp((a.ver === 'VS' ? a.vs : 0) + by * 100, -5000, 5000);
        a.ver = 'VS';
      }
    },
    onAction: (id) => {
      const now = performance.now();
      if (now - (last[id] ?? -1e9) < 350) return;
      last[id] = now;
      if (/^(sw|ap):|^(park|lights|range|master)$/.test(id)) sound.click(id);
      if (id === 'master') return alerts.acknowledge();
      if (id === 'sound') {
        sound.muted = !sound.muted;
        store('muted', sound.muted ? '1' : '0');
        return banner(sound.muted ? 'SOUND OFF' : 'SOUND ON', '#cfe3ff', 1.5);
      }
      if (id === 'rwy' || id === 'final') {
        flight.reset(id === 'rwy' ? 'runway' : 'final');
        alerts.reset();
        sound.reset(id === 'rwy');
        input.lights = id === 'final';
        menu.toggle(false);
        banner(
          id === 'rwy'
            ? `${RWY.name}  ·  runway ${RWY.id}`
            : `${RWY.name}  ·  runway ${RWY.id}, ${plane.liner ? 6 : 4} miles`,
          '#cfe3ff',
          2.5,
        );
      } else if (id === 'view') {
        S.view = S.view === 'cockpit' ? 'chase' : 'cockpit';
        applyView();
      } else if (id === 'center') applyView();
      else if (id === 'menu') menu.toggle();
      else if (id === 'guide') guide.toggle();
      else if (id.startsWith('g:')) guide.act(id);
      else if (id === 'airport') nextAirport();
      else if (id === 'start') flight.start();
      else if (id === 'park') {
        if (plane.liner) (flight as Airliner).sys.press('park', flight.onGround);
        else flight.ctl.park = !flight.ctl.park;
      } else if (id === 'lights') {
        input.lights = !input.lights;
        if (plane.liner) Object.assign((flight as Airliner).sys.sw, { landL: +input.lights, landR: +input.lights });
        if (plane.liner) (flight as Airliner).sys.rev++;
      } else if (id === 'range') {
        const k = plane.ranges;
        S.radarRange = k[(k.indexOf(S.radarRange) + 1) % k.length];
      } else if (id === 'gear' && plane.jet) {
        if (flight.onGround) return;
        flight.ctl.gearDown = !flight.ctl.gearDown;
        banner(flight.ctl.gearDown ? 'GEAR DOWN' : 'GEAR UP', '#cfe3ff', 1.5);
      } else if (id === 'side') swapSides(!swapped());
      else if (id === 'plane') fly(NEXT[choice][0]);
      else if (id === 'cold' && plane.liner) {
        (flight as Airliner).coldAndDark();
        menu.toggle(false);
        banner('Cold and dark', '#cfe3ff', 2.5);
      } else if (id.startsWith('sw:')) (flight as Airliner).sys.press(id.slice(3) as SwitchId, flight.onGround);
      else if (id.startsWith('ap:')) {
        const f = flight as Airliner;
        if (id === 'ap:ap') {
          const on = f.toggleAp();
          banner(on ? 'AUTOPILOT ON' : f.onGround ? 'AUTOPILOT: after take-off' : 'AUTOPILOT OFF', '#cfe3ff', 1.6);
        } else if (id === 'ap:athr')
          banner(f.toggleAthr() ? `AUTOTHRUST ON  ·  holds ${f.ap.spd} kt` : 'AUTOTHRUST OFF', '#cfe3ff', 2.5);
        else {
          f.ap.appr = !f.ap.appr;
          if (!f.ap.appr && f.ap.lat === 'LOC') f.ap.lat = 'HDG';
        }
      }
    },
  });
  function applyView() {
    if (S.view === 'chase') input.setChase();
    else if (renderer.xr.isPresenting) input.recenter();
    else input.setCockpitDesktop();
  }
  const sideKey = () => (plane.liner ? 'first-officer' : plane.jet ? 'stick-left' : 'right-seat');
  const swapped = () => stored(sideKey()) === '1';
  /** Jet: exchange stick and throttles. Cessna: move to the other seat. Remembered per aircraft. */
  function swapSides(on: boolean) {
    store(sideKey(), on ? '1' : '0');
    input.letGo();
    const wasOpen = panels.map((p) => p.open);
    if (plane.liner) {
      LINER.side = on ? 1 : -1;
      deckEye(plane.eye);
    } else if (plane.jet) JET.side = on ? -1 : 1;
    else setSeat(on, plane.eye);
    menu.place(plane.model.cabin.root, plane.eye, choice, on);
    guide.place(plane.model.cabin.root, plane.eye, choice, on);
    cards.place(plane.model.cabin.root, plane.eye, choice, on);
    panels.forEach((p, i) => p.toggle(wasOpen[i]));
    applyView();
  }
  /** The other airport is another region, so its scenery is loaded afresh. */
  function nextAirport() {
    const to = AIRPORTS[RWY.airport === 'ksba' ? 'vabb' : 'ksba'];
    banner(`Loading ${to.name}…`, '#cfe3ff', 9);
    goTo(to.airport);
  }
  /** Change aircraft: starts on the runway, ready to go. */
  function fly(id: PlaneId) {
    if (ticks === 1) wanted = choice;
    if (ticks >= 5) showChoice(id);
    else choice = id;
    plane = planes[id];
    flight = plane.flight;
    flight.reset('runway');
    alerts.reset();
    sound.reset(true);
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
    if (ticks >= 5) store('plane', id);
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
    const o = caster.ray.origin.applyMatrix4(toCabin),
      d = caster.ray.direction.transformDirection(toCabin);
    let r: Touch = { over: false, tick: false, pressed: null };
    for (const p of panels) if (p.open && !r.over) r = p.ray('mouse', o, d, click);
    if (r.pressed) input.act(r.pressed);
    // then the switches themselves
    const t = r.over || S.view !== 'cockpit' ? null : input.pick(o, d);
    input.aims.mouse = t;
    renderer.domElement.style.cursor = r.over || t ? 'pointer' : '';
    if (t && click) {
      t.hot = 0.25;
      if (!t.turn) input.act(t.id);
    }
    return r.over || !!t;
  };
  renderer.domElement.addEventListener('pointerdown', (e) => (drag = !mouse(e, true)));
  addEventListener('pointerup', () => (drag = false));
  addEventListener('pointermove', (e) => {
    if (renderer.xr.isPresenting) return;
    if (!drag) return void mouse(e, false);
    S.yaw -= e.movementX * 0.0035;
    S.pitch = THREE.MathUtils.clamp(S.pitch - e.movementY * 0.0035, -1.3, 1.3);
  });
  addEventListener(
    'wheel',
    (e) => {
      const t = input.aims.mouse;
      if (t?.turn) input.turn(t.id, -Math.sign(e.deltaY) * (e.shiftKey ? 10 : 1));
    },
    { passive: true },
  );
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
    fetchBank().catch(() => {}); // start() reports a failure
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
    const auto = plane.liner && (flight as Airliner).ap.athr;
    if (!S.frozen) flight.step(dt);
    if (auto && !flight.onGround && !(flight as Airliner).ap.athr)
      banner('AUTOTHRUST OFF  ·  levers at idle', '#cfe3ff', 2.5);
    for (const e of flight.events) {
      if (e.type === 'touchdown') {
        sound.touchdown(-e.vs, isPaved(flight.pos.x, flight.pos.z));
        const fpm = Math.round(-e.vs * 196.85);
        banner(`${fpm} fpm`, fpm < 200 ? '#9f9' : fpm < 450 ? '#fd0' : '#f84', 3);
      } else {
        sound.crash();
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
    labels.update(input.aims, plane.model.cabin.root, plane.eye);
    guide.update(flight, xr, dt);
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
        alerts,
      },
      dt,
    );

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
      } else {
        // the head moves a little with rough air, a rolling runway and a stalling wing; never in VR, where it would sicken
        const k = 0.0016 * flight.shake + (t.onGround ? 0.00035 * Math.min(1, t.gs / 90) : 0),
          s = S.time;
        camera.position.set(
          k * Math.sin(s * 61) * Math.sin(s * 7.3),
          k * Math.sin(s * 83 + 1) - THREE.MathUtils.clamp((t.g - 1) * 0.006, -0.012, 0.02),
          0,
        );
      }
      hud.textContent = `${t.ias.toFixed(0)} kt   ${t.altFt.toFixed(0)} ft   ${t.vsFpm.toFixed(0)} fpm   ${(t.power * 100).toFixed(0)}%${plane.liner ? `   flaps ${['0', '1', '2', '3', 'FULL'][flight.ctl.flaps]}   gear ${t.gear > 0.5 ? 'down' : 'up'}${flight.ctl.rev > 0 ? '   REVERSE' : ''}${flight.ctl.spoiler > 0 ? '   SPEED BRAKE' : ''}` : plane.jet ? `${t.ab > 0.03 ? ' AB' : ''}   M ${t.mach.toFixed(2)}   ${t.g.toFixed(1)} g   gear ${t.gear > 0.5 ? 'down' : 'up'}` : `   flaps ${t.flapDeg.toFixed(0)}°`}${flight.ctl.park ? '   PARK BRAKE (P)' : ''}`;
    }
    {
      // hearing: which way the head points, in the aircraft's own axes
      const kind = plane.liner ? 'a320' : plane.jet ? 'f22' : 'c172'; // `choice` runs ahead while loading
      const eyes = xr ? renderer.xr.getCamera() : camera;
      turnIn.copy(flight.q).invert();
      eyes.getWorldDirection(look).applyQuaternion(turnIn);
      up.setFromMatrixColumn(eyes.matrixWorld, 1).normalize().applyQuaternion(turnIn);
      if (!S.frozen) sound.say(alerts.step(dt, flight, kind, clearance(flight)));
      sound.update({
        flight,
        kind,
        outside: S.view === 'chase',
        look,
        up,
        dt,
        stall: alerts.stall,
        chime: alerts.chime,
      });
    }
    // messages that stay until the situation is resolved
    const want = flight.crashed
      ? `${flight.crashReason}  ·  ${xr ? 'A' : 'R'} to restart`
      : flight.starting > 0
        ? 'Starting…'
        : plane.liner && flight.onGround && !flight.running
          ? (flight as Airliner).sys.dc
            ? ''
            : 'COLD AND DARK  ·  overhead: BAT 1 and BAT 2 on'
          : !flight.running
            ? flight.fuel > 0
              ? `ENGINE OFF  ·  ${xr ? 'X, then START ENGINE' : 'press I'}`
              : 'OUT OF FUEL'
            : Math.max(Math.abs(flight.pos.x), Math.abs(flight.pos.z)) > 36000
              ? 'EDGE OF THE MAP  ·  turn back'
              : plane.liner && ((flight as Airliner).floor || (flight as Airliner).slow)
                ? `TOO SLOW${flight.ctl.flaps < 4 ? ' FOR THESE FLAPS  ·  add flaps' : '  ·  add thrust'}${(flight as Airliner).floor ? '  ·  automatic power' : ''}`
                : plane.liner &&
                    (flight as Airliner).ap.athr &&
                    !flight.onGround &&
                    t.agl > 450 &&
                    flight.ctl.thr > A320.clb + 0.03
                  ? 'AUTOTHRUST WAITS  ·  thrust back to CL'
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
    if (ticks === 1) fly('f22');
    if (ticks === 3) fly('a320');
    if (ticks === 5) {
      fly(wanted);
      onChoice = fly;
      onAirport = () => fly(choice);
    }
    renderer.render(scene, camera);
    // each cockpit is photographed once for the reflections in its own windows
    if (ticks === 0 || ticks === 2 || ticks === 4 || ticks === 7)
      captureRoom(renderer, scene, plane.model.root, plane.jet && !plane.liner ? [jet.cabin.hud.mesh] : []);
    if (ticks < 8 && ++ticks === 8) ready();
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
    sound,
    alerts,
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

/** Smallest height above the terrain over the next 14 seconds on the present path, m. */
function clearance(f: Flight) {
  let c = 1e4;
  for (const s of [4, 8, 14])
    c = Math.min(c, f.pos.y + f.vel.y * s - heightAt(f.pos.x + f.vel.x * s, f.pos.z + f.vel.z * s));
  return c;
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
