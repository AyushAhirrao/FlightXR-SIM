import * as THREE from 'three';
import { fetchBank } from './audio/bank';
import { Sound } from './audio/sound';
import { buildAircraft } from './cockpit/aircraft';
import { Alerts } from './sim/alerts';
import { buildInstruments, type PanelState } from './cockpit/instruments';
import { buildJet } from './cockpit/jet';
import { buildLiner } from './cockpit/liner';
import { captureRoom, mirrorRoom } from './cockpit/glass';
import * as grip from './cockpit/layout';
import { DECK, deckEye, EYE, JET, JET_EYE, LINER, setSeat, YOKE } from './cockpit/layout';
import { CrewMember, type Hold, type Wrist } from './cockpit/crew';
import { Efb, type EfbState } from './cockpit/efb';
import type { CraftId as Kind } from './sim/route';
import type { Touch } from './cockpit/panel';
import { glow } from './cockpit/crisp';
import { occlude, occlusionShader, solids } from './cockpit/occlusion';
import { PointerLabels } from './cockpit/pointer';
import { mergeStatic } from './cockpit/merge';
import { Input, type Plane } from './input/input';
import { A320, Airliner } from './sim/a320';
import { Jet } from './sim/f22';
import { AutoFlight } from './sim/autoflight';
import { Copilot, type Reach } from './sim/copilot';
import { Flight, KT, type Telemetry, WIND } from './sim/flight';
import { GroundOps, WHEELS } from './sim/ground';
import { type AirportId, AIRPORTS, frame, RWY, toLatLon, useAirport } from './sim/places';
import { makePlan, PERF } from './sim/route';
import type { SwitchId } from './sim/systems';
import { Home, type Setup, type Weather } from './ui/home';
import { LOW_MEMORY, onProgress, restartProgress } from './world/assets';
import { CAST_CABIN, CAST_GROUND } from './world/shadows';
import { Glow } from './world/glow';
import { LEAN, surface } from './world/lean';
import { city } from './world/scenery';
import { Contact } from './sim/contact';
import { pushFits, TUG } from './sim/pushing';
import { type Field, type Pt, resample } from './sim/field';
import { along, type Block, box, type Solid, touch } from './sim/solid';
import { hour, mood, sky, type TimeOfDay } from './world/mood';
import { clockIn, hourAt } from './sim/daytime';
import { type Now, weatherAt } from './world/weather';
import { airfields, loadField } from './world/airfield';
import { Greens, Tug } from './world/airfield/guide';
import { adopt } from './world/airfield/planes';
import { Traffic } from './world/airfield/traffic';
import { mirrors } from './world/probe';
import { DepthRanges, ownDepth, worldNear } from './world/depth';
import { Mist } from './world/mist';
import { buildWorld, heightAt, isPaved } from './world/world';
import { Panes } from './xr/panes';
import { applyStep, Governor, prepareSession, STEPS } from './xr/quality';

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
renderer.xr.setFoveation(0.35);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// 8 cm for the cockpit; the world has a depth range of its own, see world/depth.ts
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.08, 90000);

/** Text plane; `own`: placed by the caller instead of fixed to the view. */
function headText(w: number, h: number, y: number, own?: (m: THREE.Mesh) => void) {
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
  if (own) own(m);
  else camera.add(m);
  return (text: string, color = '#fff', px = 44) => {
    m.visible = !!text;
    if (!text) return;
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.font = `600 ${px}px system-ui, sans-serif`;
    // long messages get smaller letters, never a cut end
    const fit = Math.min(1, (c.width - 64) / g.measureText(text).width);
    px *= fit;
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
// messages have one place: a strip above the windscreen. It belongs to the aircraft, not to the head, and never
// covers the view or the instruments
let strip: THREE.Mesh;
const headMsg = headText(0.74, 0.0723, 0, (m) => (strip = m)),
  headDbg = headText(0.7, 0.06, -0.3);
let msgT = 0;
function banner(text: string, color = '#fff', secs = 4) {
  if (!ui.hidden) stage.textContent = text;
  msgEl.textContent = text;
  msgEl.style.color = color;
  msgEl.style.opacity = '1';
  headMsg(renderer.xr.isPresenting ? text : '', color);
  msgT = secs;
}

type PlaneId = Kind;
/** Longest triangle edge in the cockpits, m: enough points for stored shadows. */
const FINE = 0.17;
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

// what to fly, from where to where, with whom: chosen on the start page or on the tablet, and remembered
const query = new URLSearchParams(location.search);
const HOURS: Setup['time'][] = ['live', 'morning', 'day', 'evening', 'night'];
const setup: Setup = (() => {
  const d: Setup = {
    kind: 'c172',
    from: 'ksba',
    to: 'koxr',
    cruise: 4500,
    start: 'gate',
    crew: 'assist',
    look: 'f',
    weather: 'live',
    time: 'live',
    clouds: 'random',
    sharp: true,
  };
  try {
    Object.assign(d, JSON.parse(stored('setup') ?? '{}'));
  } catch {
    /* damaged settings: use the defaults */
  }
  // the time of day is real unless asked for otherwise, this time and not for ever
  const asked = query.get('time') as Setup['time'];
  d.time = HOURS.includes(asked) ? asked : 'live';
  const plane = query.get('plane'),
    from = query.get('airport') ?? query.get('from'),
    to = query.get('to');
  if (plane && plane in PERF) {
    if (plane !== d.kind) d.cruise = PERF[plane as Kind].cruiseFt[1];
    d.kind = plane as Kind;
  }
  if (!(d.kind in PERF)) d.kind = 'c172';
  if (from && from in AIRPORTS) d.from = from as AirportId;
  if (!(d.from in AIRPORTS)) d.from = 'ksba';
  if (to && to in AIRPORTS) d.to = to as AirportId;
  if (!(d.to in AIRPORTS) || AIRPORTS[d.to].region !== AIRPORTS[d.from].region) d.to = d.from;
  return d;
})();
if (query.has('time')) {
  // a reload starts in real time again
  const u = new URL(location.href);
  u.searchParams.delete('time');
  history.replaceState(null, '', u.href);
}
const keep = () => store('setup', JSON.stringify({ ...setup, time: undefined }));
useAirport(setup.from);
/** Before the first scenery is there, choosing another region simply starts the page again. */
function elsewhere() {
  keep();
  const u = new URL(location.href);
  for (const k of ['plane', 'airport', 'from', 'to', 'time']) u.searchParams.delete(k);
  if (setup.time !== 'live') u.searchParams.set('time', setup.time);
  location.href = u.href;
}

// the start page works while the scenery is still loading
let prepare = () => {};
let relocate: ((to: AirportId) => Promise<boolean>) | null = null;
const home = new Home({
  setup,
  changed: (k) => {
    keep();
    if (k === 'from' && AIRPORTS[setup.from].region !== frame.region) {
      setup.to = setup.from;
      keep();
      if (!relocate) return elsewhere();
      return void relocate(setup.from);
    }
    prepare();
  },
});
const planHeight = (x: number, z: number) => home.chart.height(x, z);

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
  const efb = new Efb();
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
  for (const o of [liner.parts.liner, ...liner.parts.trims]) useCabinLight(o);
  // the landing lamps do not reach the cockpit, and on a headset the fine plastic grain would only be noise
  for (const o of [
    ac.cabin.root,
    ac.parts.liner,
    jet.cabin.root,
    liner.cabin.root,
    liner.parts.liner,
    ...liner.parts.trims,
    efb.root,
  ])
    o.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (!m?.isMeshStandardMaterial) return;
      if (LEAN && m.normalMap === ac.materials.grain) m.normalMap = null;
      if (!m.defines || !('LEAN_CABIN' in m.defines)) surface(m, 'cabin');
    });
  // the outside of our own aircraft mirrors what is around it
  for (const p of [ac, jet, liner])
    p.ext.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (
        m?.isMeshStandardMaterial &&
        o !== ac.parts.liner &&
        o !== liner.parts.liner &&
        !liner.parts.trims.includes(o as THREE.Mesh)
      )
        mirrors(m, 1);
    });
  // the other aircraft at the airports have the bodies of our own
  await Promise.all([
    adopt('jet', liner.ext, [liner.parts.liner, ...liner.parts.trims], 11.33, 3.72, 16.4, 37.57, 3.95),
    adopt('ga', ac.ext, [ac.parts.liner], 1.12, 1.3, 2.05, 8.28, 1.12),
  ]).catch((e) => console.warn('fleet', e));
  mergeStatic(ac.ext);
  mergeStatic(ac.cabin.root, false, FINE);
  mergeStatic(jet.ext);
  mergeStatic(jet.cabin.root, false, FINE);
  mergeStatic(liner.ext);
  mergeStatic(liner.cabin.root, false, FINE);
  occlusionShader();
  await Promise.all([
    occlude('c172', ac.cabin.root),
    occlude('f22', jet.cabin.root),
    occlude('a320', liner.cabin.root),
  ]);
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
  efb.lit(world.cabinEnv);
  // The cockpit hides more than half of the view: drawn first, nothing is computed behind it. The sky fills what is left.
  for (const o of [ac.cabin.root, jet.cabin.root, liner.cabin.root, efb.root, ac.hands.left, ac.hands.right])
    o.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.Material;
      if (m && !Array.isArray(m) && !m.transparent && c.renderOrder === 0) c.renderOrder = -20;
    });
  const panes = new Panes(renderer, glow.screens);
  const cockpitPanes = () =>
    panes.show([
      efb.pane,
      ...(plane.liner ? liner.cabin.panes() : plane.jet ? jet.cabin.panes() : instruments.panes()),
    ]);
  const panels = [efb];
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
  for (const p of Object.values(planes)) {
    p.flight.turbulence = 1;
    // aircraft waiting in the hangar need no positions
    const { root } = p.model,
      all = root.updateMatrixWorld;
    root.updateMatrixWorld = (force) => {
      if (root.visible) all.call(root, force);
    };
  }
  const depth = new DepthRanges(renderer, scene, camera);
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
  const S = {
    view: 'cockpit',
    radarRange: 8,
    time: 0,
    recenterIn: 0,
    yaw: 0,
    pitch: -0.12,
    frozen: false,
    rate: 1,
    /** frames for which lamps are kept in the picture, so that their shaders are ready before the start */
    warm: 0,
    flying: false,
    /** cockpit light and display brightness, set with knobs */
    flood: 1,
    screens: 1,
    rough: 1,
    /** the windows need new pictures to reflect */
    reflect: false,
  };
  const nav = new AutoFlight(heightAt),
    crew = new Copilot(),
    ops = new GroundOps(),
    greens = new Greens(scene),
    tug = new Tug(scene, scene.environment),
    traffic = new Traffic(scene, scene.environment),
    draft: EfbState['draft'] = { from: setup.from, to: setup.to, kind: setup.kind, cruise: setup.cruise };

  const last: Record<string, number> = {};
  const input = new Input({
    ...plane,
    renderer,
    camera,
    panels,
    onTurn: (id, by) => {
      sound.click(id);
      const k = id.slice(5);
      if (k === 'panel') return flood(S.flood + by * 0.08);
      if (k === 'screens') {
        S.screens = THREE.MathUtils.clamp(S.screens + by * 0.06, 0.25, 1.3);
        return brightness();
      }
      if (k === 'range') {
        const r = plane.ranges;
        S.radarRange = r[THREE.MathUtils.clamp(r.indexOf(S.radarRange) + Math.sign(by), 0, r.length - 1)];
        return;
      }
      if (k === 'trim') {
        flight.ctl.trim = THREE.MathUtils.clamp(flight.ctl.trim + by * 0.02, -1, 1);
        return;
      }
      if (plane.liner) (flight as Airliner).turnKnob(k as 'spd', by);
    },
    onAction: (id) => {
      if (covered) return; // nothing to work on while the scenery is being exchanged
      const now = performance.now();
      if (now - (last[id] ?? -1e9) < 350) return;
      last[id] = now;
      if (/^(sw|ap):|^(park|lights|range|master)$/.test(id)) sound.click(id);
      if (id === 'master') return alerts.acknowledge();
      if (id.startsWith('turn:')) {
        // knobs can be pushed as well
        const k = id.slice(5);
        sound.click(id);
        if (k === 'range') S.radarRange = plane.ranges[(plane.ranges.indexOf(S.radarRange) + 1) % plane.ranges.length];
        else if (plane.liner && /^(spd|hdg|alt|vs)$/.test(k)) {
          const ok = (flight as Airliner).pushKnob(k as 'spd'),
            what = { spd: 'SPEED', hdg: 'HEADING', alt: 'ALTITUDE' }[k];
          banner(k === 'vs' ? 'LEVEL OFF' : ok ? `${what} follows the flight plan` : 'No flight plan', '#cfe3ff', 1.6);
        }
        return;
      }
      if (id.startsWith('ext:')) {
        const k = id.slice(4) as keyof typeof input.ext;
        input.ext[k] = !input.ext[k];
        return sound.click(id);
      }
      if (id === 'hour' || id === 'clouds') {
        const c = ['random', 'clear', 'few', 'many'] as const;
        if (id === 'hour') setup.time = HOURS[(HOURS.indexOf(setup.time) + 1) % 5];
        else setup.clouds = c[(c.indexOf(setup.clouds) + 1) % 4];
        keep();
        home.sync();
        if (id === 'hour') {
          if (hourNow() !== hour) blink(daylight);
          if (setup.time === 'live') banner(`Real time: ${clockIn(frame.region)}`, '#cfe3ff', 2.5);
        } else world.setClouds(coverNow());
        return;
      }
      if (id === 'flood') return flood(S.flood > 1.4 ? 0.2 : S.flood + 0.3);
      if (id === 'sharp') {
        setup.sharp = !setup.sharp;
        keep();
        home.sync();
        const s = renderer.xr.getSession();
        if (s) panes.start(s, setup.sharp);
        return banner(
          setup.sharp && panes.why ? `Sharp screens: ${panes.why}` : `Sharp screens ${setup.sharp ? 'on' : 'off'}`,
          '#cfe3ff',
          2,
        );
      }
      if (id === 'stick') {
        input.pickStick = !input.pickStick;
        input.aims.stick = null;
        store('pick', input.pickStick ? '1' : '0');
        return banner(input.pickStick ? 'RIGHT STICK: SWITCHES' : 'RIGHT STICK: FLYING', '#cfe3ff', 1.8);
      }
      if (id === 'sound') {
        sound.muted = !sound.muted;
        store('muted', sound.muted ? '1' : '0');
        return banner(sound.muted ? 'SOUND OFF' : 'SOUND ON', '#cfe3ff', 1.5);
      }
      if (id === 'ops:go') return depart();
      if (id === 'ops:gate') return blink(() => void restartAtGate());
      if (id === 'ops:auto') {
        ops.auto = !ops.auto;
        if (!ops.auto) flight.ctl.brakeL = flight.ctl.brakeR = 0;
        return banner(ops.auto ? 'COPILOT TAXIS' : 'YOU HAVE CONTROL', '#cfe3ff', 2);
      }
      if (id === 'rwy' || id === 'final') {
        leaveGround();
        const start = id === 'rwy',
          // the destination, if its ground is there already
          to = world.extended || AIRPORTS[setup.to].region !== 'ksba' || setup.to === 'ksba' ? setup.to : setup.from;
        nav.load(makePlan(setup.kind, start ? setup.from : to, start ? setup.to : to, setup.cruise, planHeight));
        useAirport(start ? setup.from : to);
        flight.reset(start ? 'runway' : 'final');
        if (!start) nav.joinFinal();
        alerts.reset();
        crew.reset();
        weather();
        S.rate = 1;
        sound.reset(start);
        input.lights = !start || hourNow() === 'night';
        efb.show(undefined, false);
        banner(`${RWY.name}  ·  runway ${RWY.id}${start ? '' : `, ${plane.liner ? 6 : 4} miles`}`, '#cfe3ff', 2.5);
      } else if (id === 'view') {
        S.view = S.view === 'cockpit' ? 'chase' : 'cockpit';
        applyView();
      } else if (id === 'center') applyView();
      else if (id === 'menu') efb.show(flight.crashed ? 'sim' : undefined, !efb.up);
      else if (id === 'guide') efb.show('check', !(efb.up && efb.page === 'check'));
      else if (id.startsWith('e:')) efb.act(id);
      else if (id.startsWith('draft:')) plannerAct(id);
      else if (id.startsWith('crew:') || id.startsWith('look:')) {
        const [k, v] = id.split(':');
        if (k === 'crew') setup.crew = v as Setup['crew'];
        else setup.look = v as Setup['look'];
        keep();
        home.sync();
        void seatCrew();
      } else if (id === 'auto') autopilot();
      else if (id === 'time') {
        S.rate = S.rate >= 8 ? 1 : S.rate * 2;
        banner(S.rate > 1 ? `TIME x${S.rate}` : 'NORMAL TIME', '#cfe3ff', 1.5);
      } else if (id.startsWith('skip:')) skip(id === 'skip:final');
      else if (id === 'weather') {
        const w: Weather[] = ['live', 'calm', 'breezy', 'gusty'];
        setup.weather = w[(w.indexOf(setup.weather) + 1) % 4];
        keep();
        home.sync();
        weather();
        world.setClouds(coverNow());
        void askWeather(true);
      } else if (id === 'home') {
        S.flying = false;
        ui.hidden = false;
        home.tab('fly');
      } else if (id === 'airport') {
        const to = frame.region === 'ksba' ? 'vabb' : 'ksba';
        void (async () => {
          if (await move(to)) {
            setup.from = setup.to = to;
            setup.cruise = PERF[setup.kind].cruiseFt[0];
            keep();
          }
          home.sync();
          // taken off the headset in the meantime: wait on the start page
          if (ui.hidden) await begin();
          else {
            fly(setup.kind);
            uncover();
          }
          if (!ui.hidden) prepare();
        })();
      } else if (id === 'start') flight.start();
      else if (id === 'park') {
        if (ops.phase === 'gate') return depart();
        if (ops.phase === 'push') return banner('Wait for the ground crew', '#cfe3ff', 2);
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
      else if (id === 'cold' && plane.liner) {
        (flight as Airliner).coldAndDark();
        efb.show(undefined, false);
        banner('Cold and dark', '#cfe3ff', 2.5);
      } else if (id.startsWith('sw:')) (flight as Airliner).sys.press(id.slice(3) as SwitchId, flight.onGround);
      else if (id.startsWith('ap:')) {
        const f = flight as Airliner;
        if (id === 'ap:ap') {
          autopilot();
        } else if (id === 'ap:athr')
          banner(f.toggleAthr() ? `AUTOTHRUST ON  ·  holds ${f.ap.spd} kt` : 'AUTOTHRUST OFF', '#cfe3ff', 2.5);
        else {
          f.ap.appr = !f.ap.appr;
          if (!f.ap.appr && f.ap.lat === 'LOC') f.ap.lat = 'HDG';
          banner(f.ap.appr ? 'APPROACH: follows the landing beam' : 'APPROACH OFF', '#cfe3ff', 1.8);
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
    if (plane.liner) {
      LINER.side = on ? 1 : -1;
      deckEye(plane.eye);
    } else if (plane.jet) JET.side = on ? -1 : 1;
    else setSeat(on, plane.eye);
    efb.place(plane.model.cabin.root, plane.eye, kindNow(), on, renderer.xr.isPresenting);
    void seatCrew();
    applyView();
    cockpitPanes();
    placeStrip();
  }
  const kindNow = (): Kind => (plane.liner ? 'a320' : plane.jet ? 'f22' : 'c172');
  input.pickStick = stored('pick') !== '0';
  // what each knob is set to, shown while it is touched
  for (const p of Object.values(planes))
    for (const t of p.targets) {
      const ap = () => (p.flight as Airliner).ap,
        show: Record<string, () => string> = {
          'turn:spd': () => `${Math.round(ap().spd)} kt`,
          'turn:hdg': () => `${String(Math.round(ap().hdg) % 360 || 360).padStart(3, '0')}°`,
          'turn:alt': () => `${Math.round(ap().alt).toLocaleString('en')} ft`,
          'turn:vs': () => (ap().ver === 'VS' ? `${ap().vs} ft/min` : 'off'),
          'turn:range': () => `${S.radarRange} km`,
          'turn:panel': () => `${Math.round(S.flood * 100)}%`,
          'turn:screens': () => `${Math.round(S.screens * 100)}%`,
          'turn:trim': () => {
            const v = Math.round(p.flight.ctl.trim * 100);
            return v ? `nose ${v > 0 ? 'up' : 'down'} ${Math.abs(v)}` : 'neutral';
          },
          park: () => (p.flight.ctl.park ? 'ON' : 'OFF'),
          lights: () => (input.lights ? 'ON' : 'OFF'),
          'ext:nav': () => (input.ext.nav ? 'ON' : 'OFF'),
          'ext:beacon': () => (input.ext.beacon ? 'ON' : 'OFF'),
          'ext:strobe': () => (input.ext.strobe ? 'ON' : 'OFF'),
          'ext:taxi': () => (input.ext.taxi ? 'ON' : 'OFF'),
          auto: () => (engaged() ? 'ON' : 'OFF'),
          'ap:ap': () => (ap().on ? 'ON' : 'OFF'),
          'ap:athr': () => (ap().athr ? 'ON' : 'OFF'),
          'ap:appr': () => (ap().appr ? 'ON' : 'OFF'),
        };
      t.value = show[t.id];
    }
  function placeStrip() {
    plane.model.cabin.root.add(strip);
    // only while loading, with nothing else to see, straight ahead
    const up = covered ? 0 : plane.liner ? 0.33 : plane.jet ? 0.36 : 0.33;
    strip.position.set(plane.eye.x, plane.eye.y + up, plane.eye.z - (plane.liner ? 0.74 : 0.8));
    strip.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().lookAt(plane.eye, strip.position, new THREE.Vector3(0, 1, 0)),
    );
  }
  function brightness() {
    glow.screens.value = S.screens * (1 - 0.42 * mood.night);
    glow.dials.value = mood.night * S.flood;
  }
  function flood(v: number) {
    S.flood = THREE.MathUtils.clamp(Math.round(v * 100) / 100, 0.1, 1.6);
    if (mood.night > 0.2) world.setTime(hour, S.flood);
    brightness();
  }
  /** The light outside: as it really is where the aircraft is, or as the player has asked for. */
  function hourNow(): TimeOfDay {
    return setup.time === 'live'
      ? hourAt(new Date(), ...toLatLon(frame.region, flight.pos.x, flight.pos.z))
      : setup.time;
  }
  let sunLook = 0;
  /** The sun goes on during a long flight: a short blink, but not close to the ground. */
  function followSun(dt: number) {
    if (setup.time !== 'live' || (sunLook += dt) < 10) return;
    sunLook = 0;
    const calmNow = flight.onGround ? flight.tel.gs < 30 : flight.tel.agl > 450;
    if (S.flying && calmNow && !moving && !covered && !after && !dark && hourNow() !== hour) blink(daylight);
  }
  /** Light everything for the hour. */
  function daylight() {
    world.setTime(hourNow(), S.flood);
    brightness();
    input.lights ||= hourNow() === 'night';
    S.reflect = true;
  }
  /** Wind and rough air, set after every restart. */
  let today: Now | null = null;
  /** Ask for the real weather, and use it once it is there. Without an answer it stays an ordinary day. */
  async function askWeather(tell = false) {
    const id = setup.from;
    if (setup.weather !== 'live') return;
    const now = await weatherAt(id);
    if (setup.weather !== 'live' || setup.from !== id) return;
    today = now;
    weather();
    world.setClouds(coverNow());
    if (tell) banner(now ? now.text : 'No weather report. Breezy.', '#cfe3ff', 4);
  }
  const coverNow = () => (today && setup.clouds === 'random' ? today.clouds : setup.clouds);
  function weather() {
    const live = setup.weather === 'live' && AIRPORTS[setup.from].region === frame.region ? today : null;
    const grey = live?.grey ?? 0,
      haze = live?.haze ?? 0;
    if (grey !== world.grey || haze !== world.haze) {
      world.grey = grey;
      world.haze = haze;
      world.setTime(hour, S.flood);
    }
    if (live) {
      flight.wind.set(live.wind[0], 0, live.wind[1]);
      S.rough = flight.turbulence = live.rough;
      return;
    }
    const [wind, rough] = { calm: [0.15, 0.1], breezy: [1, 1], gusty: [2.2, 2.2], live: [1, 1] }[setup.weather];
    flight.wind
      .copy(WIND)
      .applyAxisAngle(up.set(0, 1, 0), -RWY.rot)
      .multiplyScalar(wind);
    S.rough = rough;
    flight.turbulence = rough;
  }

  // ---------- the other pilot ----------
  const people: Partial<Record<'f' | 'm', Promise<CrewMember>>> = {};
  let mate: CrewMember | null = null,
    /** the player's own body, without a head */
    me: CrewMember | null = null,
    seating = 0;
  const person = (look: 'f' | 'm') =>
    (people[look] ??= CrewMember.load(look, world.cabinEnv).catch((e) => {
      console.warn('pilot', e);
      delete people[look];
      return null;
    }));
  /** Put someone into a seat: back angle, hands in the lap, feet near the pedals. */
  function seatIn(c: CrewMember, eye: THREE.Vector3, kind: Kind) {
    if (kind === 'a320') {
      c.idle.L.set(-0.16, -0.56, -0.3);
      c.idle.R.set(0.16, -0.56, -0.3);
      c.sit(plane.model.cabin.root, eye, 0.24, new THREE.Vector3(0.12, -1.12, -0.76), c.tall ? 0.055 : 0);
    } else if (kind === 'f22') {
      c.idle.L.set(-0.15, -0.54, -0.3);
      c.idle.R.set(0.15, -0.54, -0.3);
      c.sit(plane.model.cabin.root, eye, 0.3, new THREE.Vector3(0.13, -0.92, -0.85));
    } else {
      c.idle.L.set(-0.15, -0.55, -0.27);
      c.idle.R.set(0.15, -0.55, -0.27);
      c.sit(plane.model.cabin.root, eye, 0.18, new THREE.Vector3(0.12, -0.96, -0.72));
    }
    c.seat.copy(eye);
  }
  /** Put the chosen copilot in the free seat, or nobody. */
  async function seatCrew() {
    const turn = ++seating,
      kind = kindNow();
    crew.mode = kind === 'f22' ? 'off' : setup.crew;
    nav.crewFlies = crew.mode === 'fly';
    nav.throttleHelp = crew.mode !== 'off';
    mate?.dispose();
    me?.dispose();
    mate = me = null;
    // two different people
    const mine = setup.look === 'm' ? 'f' : 'm',
      withMate = crew.mode !== 'off' && setup.look !== 'none',
      [self, c] = await Promise.all([person(mine), withMate ? person(setup.look as 'f' | 'm') : null]);
    if (turn !== seating) return;
    if (self) {
      const eye = plane.eye.clone();
      if (kind === 'a320') eye.y -= 0.03;
      seatIn(self, eye, kind);
      self.look(S.view === 'chase', kind === 'f22');
      me = self;
      ownDepth(self.root);
    }
    if (!c) return;
    const eye = plane.eye.clone();
    eye.x *= -1;
    eye.y -= kind === 'a320' ? 0.03 : 0.02;
    // in the Cessna the seat is pulled forward to reach the throttle
    eye.z += kind === 'a320' ? 0.05 : -0.08;
    seatIn(c, eye, kind);
    c.look(true);
    mate = c;
    ownDepth(c.root);
  }
  const eyes = new THREE.Vector3(),
    eyesQ = new THREE.Quaternion(),
    wrists: Record<'L' | 'R', Wrist> = {
      L: { p: new THREE.Vector3(), q: new THREE.Quaternion(), c: [] },
      R: { p: new THREE.Vector3(), q: new THREE.Quaternion(), c: [] },
    };
  /** Move the player's own arms: with the controllers, or on the controls when flying with keys. */
  function moveMe(dt: number, xr: boolean) {
    if (!me) return;
    const out: Partial<Record<'L' | 'R', Wrist | Hold>> = {};
    for (const side of ['left', 'right'] as const) {
      const k = side === 'left' ? 'L' : 'R',
        h = input.hands[side],
        drawn = ac.hands[side];
      if (h.known && xr) {
        drawn.visible = false;
        const hold = input.holdOf(side);
        if (hold) {
          out[k] = hold;
          continue;
        }
        const tip = drawn.tip.clone().applyQuaternion(drawn.quaternion).add(drawn.position),
          [fist, thumb, index] = h.curl;
        me.wrist(
          k,
          drawn.along.clone().applyQuaternion(drawn.quaternion),
          drawn.palm.clone().applyQuaternion(drawn.quaternion),
          tip,
          [fist * 1.12, index, thumb * 0.55],
          wrists[k],
        );
        out[k] = wrists[k];
      } else if (!xr && S.flying && !flight.crashed && crew.mode !== 'fly') {
        const stick = plane.liner
          ? LINER.side < 0
            ? 'L'
            : 'R'
          : plane.jet
            ? JET.side > 0
              ? 'R'
              : 'L'
            : swapped()
              ? 'R'
              : 'L';
        out[k] = input.holdOf(side, k === stick ? 'yoke' : 'throttle');
      }
    }
    me.look(S.view === 'chase', plane.jet && !plane.liner);
    me.follow(dt, out, xr && S.view === 'cockpit' ? input.head(eyes, eyesQ) : me.seat);
  }
  const reachFor = (r: Reach): Hold => {
    const c = flight.ctl,
      v = new THREE.Vector3();
    if (plane.liner) {
      if (r === 'gear') return { at: grip.deckGearGrip(input.gearLever, v), grip: 'over' };
      if (r === 'flaps') return { at: grip.deckFlapsGrip(input.flapLever, v), grip: 'over' };
      if (r === 'throttle') return { at: grip.spoilerGrip(c.spoiler, v), grip: 'over' };
      return { at: v.set(0, -0.246, -0.632).add(DECK), grip: 'point' };
    }
    if (r === 'flaps') return { at: grip.flapsGrip(input.flapLever, v).setZ(grip.SUB_Z + 0.052), grip: 'pinch' };
    if (r === 'throttle') return { at: grip.throttleGrip(c.thr, v), grip: 'over' };
    return { at: v.set(grip.px(660), grip.py(271), grip.PANEL_Z + 0.02), grip: 'point' };
  };
  /** Hands that stay on the controls: flying, the outer one on stick or yoke, the inner one on the power when it matters. */
  const holding = (): Partial<Record<'L' | 'R', Hold>> => {
    if (!mate || crew.mode !== 'fly' || flight.crashed || nav.stage === 'landed') return {};
    const v = new THREE.Vector3(),
      s = Math.sign(mate.seat.x),
      out: Partial<Record<'L' | 'R', Hold>> = {},
      busy = /takeoff|approach|landing/.test(nav.stage) || (flight.onGround && nav.stage === 'climb');
    if (plane.liner) {
      const t = JET.stickTilt,
        axis = new THREE.Vector3(Math.sin(input.showRoll * t), 1, Math.sin(input.showPitch * t)).normalize();
      v.set(s * LINER.stick.x, LINER.stick.y, LINER.stick.z)
        .add(DECK)
        .addScaledVector(axis, 0.119);
      out[s > 0 ? 'R' : 'L'] = { at: v, grip: 'post', axis };
      if (busy) out[s > 0 ? 'L' : 'R'] = { at: grip.thrustGrip(flight.ctl.thr, flight.ctl.rev), grip: 'over' };
      return out;
    }
    // the horn of the wheel, which slides and turns
    const a = -input.showRoll * YOKE.rollMax,
      x = s * 0.1435,
      y = 0.022,
      cx = -YOKE.cx - 0.005;
    v.set(
      cx + x * Math.cos(a) - y * Math.sin(a),
      YOKE.cy + x * Math.sin(a) + y * Math.cos(a),
      YOKE.z0 + input.showPitch * YOKE.travel,
    );
    out[s > 0 ? 'R' : 'L'] = {
      at: v,
      grip: 'post',
      axis: new THREE.Vector3(-s * 0.1, 1, 0).normalize().applyAxisAngle(new THREE.Vector3(0, 0, 1), a),
    };
    if (busy) out[s > 0 ? 'L' : 'R'] = { at: grip.throttleGrip(flight.ctl.thr), grip: 'over' };
    return out;
  };

  // ---------- on the ground ----------
  /** the jet bridge that belongs to the player's stand */
  const gangway = () => {
    if (!ops.stand?.bridge || !ops.field) return;
    airfields.get(ops.field.id)?.apron.bridge(ops.stand, ops.bridge, 'a320');
  };
  let bridged = -1;
  function leaveGround() {
    if (ops.stand && ops.bridge) {
      ops.bridge = 0;
      gangway();
    }
    ops.off();
    // somewhere else now: the others take new places, and the runway is free
    traffic.restart();
    world.redraw();
    nav.taxiing = false;
    greens.update(1, () => []);
    tug.update(0, { p: [0, 0], hdg: 0 });
  }
  /** Brake released at the gate. */
  function depart() {
    if (ops.phase !== 'gate') return;
    ops.auto = crew.mode === 'fly';
    ops.leave(flight);
    if (plane.liner) input.lights = hourNow() !== 'day';
  }
  /** Put the aircraft on a stand of the departure airport. False when its layout is not known. */
  async function toGate() {
    leaveGround();
    const field = await loadField(setup.from);
    if (!field || !ops.park(field, flight, kindNow())) return false;
    const s = ops.stand.p[ops.stand.p.length - 1];
    airfields.get(setup.from)?.apron.clear(s, WHEELS[kindNow()].span, swept([...ops.back, ...ops.route.p]));
    bridged = -1;
    nav.taxiing = true;
    sound.reset(true);
    input.letGo();
    return true;
  }
  async function restartAtGate() {
    nav.load(makePlan(setup.kind, setup.from, setup.to, setup.cruise, planHeight));
    useAirport(setup.from);
    flight.reset('runway');
    weather();
    alerts.reset();
    crew.reset();
    S.rate = 1;
    await world.settle(flight.pos.x, flight.pos.z);
    if (!(await toGate())) banner('No gate here: starting on the runway', '#ffb95e', 3);
    efb.show('flight', false);
  }
  function groundStep(dt: number) {
    // rolling out after landing: where to park
    if (
      nav.plan &&
      nav.stage === 'landed' &&
      ops.phase === 'off' &&
      flight.onGround &&
      !flight.crashed &&
      !ops.route &&
      flight.tel.gs < (plane.liner ? 48 : plane.jet ? 45 : 30) &&
      !homeward
    ) {
      homeward = true;
      const a = airfields.get(RWY.airport),
        ok = ops.arrive(
          a?.f ?? null,
          flight,
          kindNow(),
          (q) => !!a?.apron.stands.has(q) || traffic.has(q) || (plane.liner && !ops.fits(q, [], [])),
        );
      if (ok) {
        ops.auto = crew.mode === 'fly';
        ops.touch = Math.round(landedAt);
        if (!ops.auto) flight.ctl.brakeL = flight.ctl.brakeR = 0;
        a.apron.clear(ops.stand.p[ops.stand.p.length - 1], WHEELS[kindNow()].span, swept(ops.route.p));
        flight.ctl.rev = 0;
      }
    }
    if (nav.stage !== 'landed') homeward = false;
    lookAhead(dt);
    const e = ops.step(dt, flight);
    nav.taxiing = ops.busy;
    if (e) {
      banner(e.text, e.colour ?? '#cfe3ff', e.secs ?? 3);
      if (e.say === 'g.cleared') sound.cleared(kindNow());
      else if (e.say) sound.say(['static', e.say, 'static']);
    }
    greens.update(dt, () => ops.greens(360));
    if (ops.stand?.bridge && Math.abs(ops.bridge - bridged) > 1e-4) {
      bridged = ops.bridge;
      gangway();
      world.redraw();
    }
    if (ops.phase === 'push' || (ops.phase === 'gate' && plane.liner) || tugged) {
      tugged = ops.tug > 0.01;
      const at = ops.tugAt(flight);
      if (ops.tug === 1) tugSide = 0;
      else tugSide ||= wayOff(at);
      tug.update(ops.tug, at, tugSide || 26);
    }
  }
  /** Where the tug drives to when it is done: to the side that has room. */
  let tugSide = 0;
  const wayOff = (at: { p: Pt; hdg: number }) =>
    [26, -26, 17, -17, 10, -10].find((side) =>
      [0.3, 0.6, 1].every((e) => {
        const t = Tug.at(e, at, side);
        return !inTheWay([box(t.p, t.hdg, TUG.width, TUG.length, heightAt(...t.p) + 0.3, heightAt(...t.p) + 2.6)])
          .length;
      }),
    ) ?? 10;
  /** Only what never moves: others make room, houses do not. */
  const walls = (f: Field) => (b: Block[]) =>
    [...city.solid.hits(b), ...(airfields.get(f.id)?.solid.hits(b) ?? [])].filter((s) =>
      /building|bridge|mast/.test(s.what),
    );
  ops.fits = (s, back, out) => pushFits(s, back, out, WHEELS.a320.nose + WHEELS.a320.main, walls(ops.field), heightAt);
  traffic.fits = (s, back, out, wheelbase, shape) =>
    pushFits(s, back, out, wheelbase, walls(airfields.get(RWY.airport).f), heightAt, shape);
  // ---------- nothing goes through anything ----------
  const contact = new Contact();
  /** What these blocks touch: buildings, bridges, parked and moving aircraft, vehicles. */
  const inTheWay = (b: Block[]): Solid[] => {
    const { x, z } = flight.pos,
      // the tug and the bridge come as close as they have to
      but = ops.phase === 'dock' ? (s: Solid) => s.what === 'a jet bridge' : undefined,
      out = city.solid.hits(b);
    for (const a of airfields.values())
      if (Math.hypot(a.f.rwy.x - x, a.f.rwy.z - z) < 9000) out.push(...a.solid.hits(b, but));
    for (const s of [...traffic.bodies(), ...[...airfields.values()].flatMap((a) => a.cars.near(x, z, 32))])
      if (touch(b, s.parts)) out.push(s);
    return out;
  };
  function touchStep(dt: number) {
    if (/gate|push|parked/.test(ops.phase) || flight.tel.agl > 130) return contact.reset();
    const text = contact.step(dt, flight, kindNow(), inTheWay);
    if (text) banner(text, '#ffb95e', 3);
  }
  /** Ground that the player's aircraft covers on its way: wheels and engines low, wings higher, and in bends the nose and the
   * tail swing out beyond the line that the wheels follow. */
  const swept = (p: Pt[]): Block[] => {
    const w = WHEELS[kindNow()].span,
      q = resample(p, 12),
      high = plane.liner ? 2.2 : plane.jet ? 1.5 : 1.8,
      [front, back, wide] = plane.liner ? [18, 20, 7] : plane.jet ? [11, 9, 5] : [3, 6, 3];
    return q.slice(1).flatMap((b, i) => {
      const a = q[i],
        y = heightAt(...b),
        way = Math.atan2(b[0] - a[0], -(b[1] - a[1])),
        at = (d: number): Pt => [b[0] + Math.sin(way) * d, b[1] - Math.cos(way) * d];
      return [
        ...along([a, b], plane.liner ? 15 : plane.jet ? 9 : 4, y - 1, y + 4),
        ...along([a, b], w + 4, y + high, y + 12),
        box(at((front - back) / 2), way, wide, front + back, y - 1, y + 7),
      ];
    });
  };

  let looked = 0,
    cleared: typeof ops.route = null,
    /** ground that the aircraft is about to cover: others keep out of it */
    soon: Block[] = [];
  /** How much of the taxi route ahead is free of others: the copilot stops there, and the player is told. */
  function lookAhead(dt: number) {
    if (!/taxi|dock/.test(ops.phase)) {
      soon = [];
      return void (ops.clear = Infinity);
    }
    // another way than the one that was cleared: nothing may stand on it either
    if (ops.route && ops.route !== cleared) {
      cleared = ops.route;
      airfields.get(ops.field.id)?.apron.clear([1e9, 1e9], 0, swept(ops.route.p));
    }
    if ((looked -= dt) > 0) return;
    looked = 0.25;
    const was = ops.clear,
      nose = plane.liner ? 19 : plane.jet ? 11 : 4,
      { x, z } = flight.pos,
      there = [...traffic.bodies(), ...[...airfields.values()].flatMap((a) => a.cars.near(x, z, 90))].map(
        (s) => s.parts,
      );
    ops.clear = Infinity;
    soon = [];
    let last: Pt = [x, z],
      d = 0,
      free = true;
    for (const p of resample([last, ...ops.greens(nose + 75)], 6)) {
      const l = Math.hypot(p[0] - last[0], p[1] - last[1]);
      if (l < 1) continue;
      d += l;
      // from the wings on, not only from the nose
      const way = swept([last, p]);
      last = p;
      if (d < nose + 12 + flight.tel.gs * 2.2) soon.push(...way);
      if (!free || d <= nose || !there.some((t) => touch(way, t))) continue;
      ops.clear = Math.max(0, d - nose - 12);
      free = false;
    }
    if (ops.clear < 30 && was > 30) banner('Traffic ahead: wait', '#ffb95e', 3);
  }

  const headingNow = () => {
    look.set(0, 0, -1).applyQuaternion(flight.q);
    return Math.atan2(look.x, -look.z);
  };
  // on the ground ops asks, in the air and on the runway this tells the tower what the player is doing
  ops.tower = () => (traffic.tower.ask('me') ? '' : traffic.tower.why('me'));
  function runwayUse(f: (typeof ops)['field'], d: number) {
    const w = traffic.tower,
      t = flight.tel;
    if (!f) return;
    const off = f.offMain(flight.pos.x, flight.pos.z);
    if (flight.crashed) return w.leave('me');
    if (flight.onGround) {
      if (off < 6) {
        if (w.holder !== 'me') w.take('me', nav.stage === 'landed' ? 'land' : 'go');
      } else if (off > 40 && !ops.cleared && !ops.crossing) w.leave('me');
      return;
    }
    // airborne: away, or coming in
    const towards = (f.rwy.x - flight.pos.x) * flight.vel.x + (f.rwy.z - flight.pos.z) * flight.vel.z > 0;
    if (/approach|landing/.test(nav.stage) && towards && d < 12000)
      w.ask('me', true, Math.max(0, d - f.rwy.len / 2) / Math.max(20, t.gs / KT));
    else if (t.agl > 60) w.leave('me');
  }

  let homeward = false,
    tugged = false,
    landedAt = 0;

  // ---------- the flight plan ----------
  function autopilot() {
    const f = flight as Airliner;
    if (!nav.plan) {
      if (!plane.liner) return banner('AUTOPILOT: choose a flight first', '#ffb95e', 2.5);
      const on = f.toggleAp();
      return banner(on ? 'AUTOPILOT ON' : f.onGround ? 'AUTOPILOT: after take-off' : 'AUTOPILOT OFF', '#cfe3ff', 1.6);
    }
    let on: boolean;
    if (plane.liner) {
      if (f.ap.on) on = f.ap.on = false;
      else {
        f.route = nav;
        on = f.navOn();
        if (on && !f.ap.athr) f.toggleAthr();
      }
    } else on = nav.toggle(flight);
    if (!on) S.rate = 1;
    banner(
      on
        ? 'AUTOPILOT ON  ·  follows the route'
        : flight.onGround || flight.tel.agl < 60
          ? 'AUTOPILOT: after take-off'
          : 'AUTOPILOT OFF',
      '#cfe3ff',
      2,
    );
  }
  const engaged = () => (plane.liner ? (flight as Airliner).ap.on : nav.on);

  /** Mist outside for a moment while the aircraft is moved; the cockpit stays. */
  const mist = new Mist();
  camera.add(mist.mesh);
  let dark = 0,
    after: (() => void) | null = null;
  function blink(fn: () => void) {
    dark = 1;
    after = fn;
  }
  function skip(toApproach: boolean) {
    if (!nav.plan || flight.crashed) return;
    if (flight.onGround && nav.stage === 'landed') return banner('You have arrived', '#cfe3ff', 2);
    const f = nav.plan.fixes,
      join = f.findIndex((q) => q.id === 'JOIN'),
      to = toApproach ? join : nav.leg;
    if (nav.leg > join) return banner('Already on the approach', '#cfe3ff', 2);
    blink(() => {
      nav.skip(flight, to);
      weather();
      crew.reset();
      sound.reset(false);
      input.yokeRoll = input.yokePitch = 0;
      banner(`${f[to].id} ahead  ·  autopilot on`, '#cfe3ff', 3);
    });
  }

  // ---------- loading while the headset stays on ----------
  const lamps: Record<Kind, THREE.SpotLight[]> = {
    c172: [ac.parts.landing],
    f22: [jet.parts.landing],
    a320: liner.parts.landing,
  };
  let calm = 0,
    covered = '',
    moving = false;
  /** Dark with a line of text: the flight waits, the head stays free to move. */
  function cover(text: string) {
    if (!covered) {
      input.letGo();
      efb.show(undefined, false);
    }
    const first = !covered;
    covered = text;
    if (first) placeStrip();
    S.flying = false;
    S.rate = 1;
    dark = 1;
    banner(text, '#cfe3ff', 600);
  }
  function uncover() {
    if (!covered) return;
    covered = '';
    placeStrip();
    dark = 0;
    banner('', '#fff', 0);
  }
  /** Exchange the scenery for another region's. If that fails, the old one is fetched again. False if we stayed. */
  async function move(to: AirportId): Promise<boolean> {
    if (moving) return false;
    moving = true;
    const back = RWY.airport,
      show = (id: AirportId, lead: string) => {
        let last = -1;
        const say = (part: number) => {
          const p = Math.min(99, Math.floor(part * 100));
          if (p === last) return;
          last = p;
          cover(`${lead} ${AIRPORTS[id].name}  ·  ${p}%`);
        };
        say(0);
        restartProgress((n, total) => say(n / total));
        // give the dark screen time to appear before the heavy work starts
        return new Promise((r) => setTimeout(r, 350));
      };
    let ok = true;
    try {
      await show(to, 'Loading');
      await world.travel(to);
    } catch (e) {
      console.warn('region', to, e);
      ok = false;
      for (;;) {
        try {
          await show(back, `Could not load ${AIRPORTS[to].name}. Back to`);
          await world.travel(back);
          break;
        } catch (e2) {
          console.warn('region', back, e2);
          cover('No connection. Trying again…');
          await new Promise((r) => setTimeout(r, 4000));
        }
      }
    }
    restartProgress(() => {});
    await home.region();
    moving = false;
    return ok;
  }

  /** Plan the chosen flight and put the aircraft on the runway. */
  async function begin() {
    // all loading happens now, behind a dark screen, so the first minutes in the air are smooth
    const far = setup.from !== 'ksba' || setup.to !== 'ksba',
      name = () => AIRPORTS[setup.from].name;
    cover(`Preparing ${name()}…`);
    await wait(360);
    if (frame.region === 'ksba' && far && !world.extended) {
      await world.extend(true);
      if (!world.extended) {
        // stay where the ground is
        setup.from = setup.to = 'ksba';
        keep();
        home.sync();
        cover('Could not load the other airports  ·  check your connection');
        await wait(3500);
      }
    }
    Object.assign(draft, { from: setup.from, to: setup.to, kind: setup.kind, cruise: setup.cruise });
    nav.load(makePlan(setup.kind, setup.from, setup.to, setup.cruise, planHeight));
    fly(setup.kind);
    daylight();
    // not worth waiting for: it may arrive during the first seconds
    void askWeather();
    world.setClouds(coverNow());
    crew.reset();
    efb.page = 'flight';
    await Promise.race([world.settle(flight.pos.x, flight.pos.z), wait(20000)]);
    if (setup.start === 'gate') await toGate();
    else leaveGround();
    world.probe.update(0, flight.pos, flight.tel.agl, [plane.model.root], true);
    S.warm = 5;
    // a few pictures behind the dark screen: shaders and textures reach the graphics chip now
    await steady();
    ownDepth(plane.model.root);
    if (!renderer.xr.isPresenting && !ui.hidden) return uncover();
    S.rate = 1;
    uncover();
    S.flying = true;
    banner(plane.name, '#cfe3ff', 2.5);
  }
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  /** Until pictures come evenly, 4 seconds at most. */
  async function steady() {
    const end = performance.now() + 4000;
    calm = 0;
    while (calm < 24 && performance.now() < end) await wait(50);
  }
  /** Buttons of the "New flight" page on the tablet. */
  function plannerAct(id: string) {
    const [, what, v] = id.split(':');
    if (what === 'kind') {
      draft.kind = v as Kind;
      draft.cruise = PERF[draft.kind].cruiseFt[1];
    } else if (what === 'from' || what === 'to') draft[what] = v as AirportId;
    else if (what === 'cruise') {
      const c = PERF[draft.kind].cruiseFt,
        d = draft.kind === 'c172' ? 500 : 1000;
      draft.cruise = THREE.MathUtils.clamp(draft.cruise + (v === 'up' ? d : -d), c[0], c[2]);
    } else if (what === 'go') {
      Object.assign(setup, draft);
      keep();
      home.sync();
      blink(() => void begin());
    }
  }

  /** Change aircraft: starts on the runway, ready to go. */
  function fly(id: PlaneId) {
    leaveGround();
    plane = planes[id];
    flight = plane.flight;
    useAirport(setup.from);
    flight.reset('runway');
    weather();
    alerts.reset();
    sound.reset(true);
    for (const p of Object.values(planes)) p.model.root.visible = p === plane;
    plane.ac.rig.add(camera);
    plane.model.cabin.root.add(ac.hands.left, ac.hands.right);
    S.radarRange = plane.ranges[1];
    S.view = 'cockpit';
    input.lights = hourNow() === 'night';
    input.use(plane);
    swapSides(swapped());
    world.fitShadows(...plane.shade);
    ownDepth(plane.model.root);
    applyView();
    if (S.flying) banner(plane.name, '#cfe3ff', 2.5);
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

  /** Load what the chosen flight needs while the briefing is being read. */
  prepare = () => {
    const other = (id: AirportId) => id !== 'ksba' && id !== 'vabb';
    if (!other(setup.from) && !other(setup.to)) return enable(true);
    if (world.extended || !other(setup.from)) {
      void world.extend();
      return enable(true);
    }
    enable(false);
    stage.textContent = `Loading ${AIRPORTS[setup.from].name}`;
    load.hidden = false;
    const from = setup.from;
    void world.extend(true).then(() => {
      if (setup.from !== from) return prepare();
      load.hidden = world.extended;
      enable(world.extended);
      if (!world.extended) stage.textContent = `Could not load ${AIRPORTS[from].name}. Check your connection.`;
    });
  };
  const enable = (on: boolean) => {
    btnDesktop.disabled = !on;
    btnVR.disabled = !on || !vr;
  };
  btnDesktop.onclick = () => {
    sound.start();
    ui.hidden = true;
    void begin();
  };
  const vr = navigator.xr && (await navigator.xr.isSessionSupported('immersive-vr').catch(() => false));
  if (vr) {
    btnVR.onclick = async () => {
      try {
        const session = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'layers'],
        });
        prepareSession(renderer, session);
        await renderer.xr.setSession(session);
        panes.start(session, setup.sharp);
        if (session.supportedFrameRates?.includes(72)) await session.updateTargetFrameRate(72).catch(() => {});
        sound.start();
        ui.hidden = true;
        await begin();
        S.recenterIn = 20;
        session.addEventListener('end', () => {
          panes.stop();
          ui.hidden = false;
          S.flying = false;
          home.sync();
          applyView();
        });
      } catch (e) {
        banner(`VR: ${(e as Error).message}`, '#f88', 6);
      }
    };
  } else btnVR.textContent = 'No headset found';
  // buttons appear once a few frames are on screen, so entering never stalls on shader compilation
  const ready = () => {
    load.hidden = true;
    prepare();
    fetchBank().catch(() => {}); // start() reports a failure
  };

  // choosing Mumbai or California on the start page
  relocate = async (to) => {
    if (moving) return false;
    enable(false);
    load.hidden = false;
    const ok = await move(to);
    if (!ok) setup.from = setup.to = RWY.airport;
    keep();
    // what was chosen in the meantime counts
    if (AIRPORTS[setup.from].region !== frame.region) return relocate(setup.from);
    uncover();
    fly(setup.kind);
    home.sync();
    load.hidden = true;
    prepare();
    return ok;
  };
  const governor = new Governor(),
    lens = LOW_MEMORY || new URLSearchParams(location.search).get('glow') === '0' ? null : new Glow(renderer);
  const clock = new THREE.Timer(),
    hud = $('hud');
  let dbgT = 0,
    stats = '',
    frames = 0,
    since = 0,
    /** time spent in this program per picture, ms */
    work = 0;
  let sticky = '';
  /** Navigation, and the autopilot or copilot on the controls. */
  function assist(dt: number) {
    if (!nav.plan) return;
    nav.navigate(flight);
    if (ops.busy) return;
    if (plane.liner) nav.flyLiner(flight as Airliner, dt);
    else nav.fly(flight, dt, plane.jet ? 'f22' : 'c172');
  }
  function copilotActs(dt: number) {
    const a = crew.step(dt * S.rate, flight, plane.liner ? 'a320' : 'c172', nav);
    if (!a) return;
    const c = flight.ctl;
    const f = flight,
      work = () => {
        if (f !== flight || f.crashed) return;
        if (a.flaps !== undefined) c.flaps = a.flaps;
        if (a.gear !== undefined) c.gearDown = a.gear;
        if (a.brake !== undefined) c.spoiler = a.brake;
        if (a.lights !== undefined && a.lights !== input.lights) input.act('lights');
      };
    // the lever moves when the hand gets there; with nobody to see, or time running fast, at once
    if (a.reach && mate && S.rate === 1) mate.touch(() => reachFor(a.reach), work);
    else work();
    if (a.say) sound.say([`${a.say}.${setup.look === 'm' ? 'm' : 'f'}`]);
    if (a.text) {
      mate?.speak(0.35 + a.text.length * 0.058);
      banner(`Copilot: ${a.text}`, '#b9d6ff', 2.6);
    }
  }
  renderer.setAnimationLoop((now) => {
    const began = performance.now();
    clock.update(now);
    const dt = THREE.MathUtils.clamp(clock.getDelta(), 0, 0.05),
      t = flight.tel,
      xr = renderer.xr.isPresenting;
    S.time += dt;
    calm = clock.getDelta() < 0.03 ? calm + 1 : 0;
    if (dark > 0 || after) {
      mist.level += dt * 3.2;
      if (mist.level >= 1 && after) {
        // one more picture with the mist closed, then the change
        const work = after;
        after = null;
        dark = 0;
        work();
      }
    } else if (mist.level > 0) mist.level -= dt * 1.1;
    const auto = plane.liner && (flight as Airliner).ap.athr;
    // on the start page the aircraft waits on the runway
    const live = !S.frozen && (S.flying || ticks < 8);
    if (S.rate > 1 && (!engaged() || flight.onGround || nav.stage === 'approach' || nav.stage === 'landing')) {
      S.rate = 1;
      banner('NORMAL TIME', '#cfe3ff', 1.5);
    }
    if (live)
      for (let i = 0; i < S.rate; i++) {
        if (i) assist(dt);
        flight.step(dt);
        touchStep(dt);
      }
    if (auto && !flight.onGround && !(flight as Airliner).ap.athr)
      banner('AUTOTHRUST OFF  ·  levers at idle', '#cfe3ff', 2.5);
    for (const e of flight.events) {
      if (e.type === 'touchdown') {
        sound.touchdown(-e.vs, isPaved(flight.pos.x, flight.pos.z));
        const fpm = Math.round(-e.vs * 196.85);
        landedAt = fpm;
        banner(`${fpm} fpm`, fpm < 200 ? '#9f9' : fpm < 450 ? '#fd0' : '#f84', 3);
      } else {
        sound.crash();
        msgT = 0;
        efb.show('sim');
      }
    }
    input.update(dt);
    if (live) {
      // pedals or brakes moved by hand: the pilot steers again
      if (ops.auto && crew.mode !== 'fly' && Math.max(Math.abs(flight.ctl.rud), flight.ctl.brakeL) > 0.35)
        input.act('ops:auto');
      groundStep(dt);
    }
    if (live) {
      assist(dt);
      if (!plane.jet || plane.liner) copilotActs(dt);
    }
    mate?.update(dt, holding());
    moveMe(dt, xr);
    plane.model.root.position.copy(flight.pos);
    plane.model.root.quaternion.copy(flight.q);
    input.mateFlies = crew.mode === 'fly' && plane.liner && engaged();
    input.show(dt, engaged() || crew.mode === 'fly');
    plane.model.animate(flight, input, S.time, dt);
    // a lamp that is off still costs time in every pixel, unless it is not there at all
    if (S.warm > 0) S.warm--;
    for (const l of lamps[kindNow()]) l.visible = l.intensity > 0 || S.warm > 0;
    world.update(
      flight,
      S.time,
      [...(t.agl < 12 ? [Contact.body(flight, kindNow())] : []), ...traffic.bodies().map((s) => s.parts)],
      [soon, ...traffic.soon()],
    );
    if (live) {
      // others move at the airport the player is at, or is flying to
      const a = airfields.get(RWY.airport),
        d = Math.hypot(flight.pos.x - RWY.x, flight.pos.z - RWY.z);
      traffic.use(a && d < 16000 ? a.f : null, () =>
        a.f.stands.filter((s) => !a.apron.stands.has(s) && s !== ops.stand),
      );
      runwayUse(a?.f ?? null, d);
      traffic.update(dt, {
        x: flight.pos.x,
        z: flight.pos.z,
        up: t.agl,
        route: ops.route?.p ?? [],
        soon: ops.phase === 'push' || (ops.phase === 'taxi' && (ops.left < 900 || !ops.cleared)),
        hdg: headingNow(),
        parked: /gate|parked/.test(ops.phase),
        rolls: /taxi|dock/.test(ops.phase) && t.gs > 1,
      });
    }
    // clouds are bumpy inside
    if (live) flight.turbulence = S.rough + world.inCloud * 1.3;
    labels.update(
      input.aims,
      { left: !!input.hands.left.knob, right: !!input.hands.right.knob, mouse: false, stick: input.turning },
      plane.model.cabin.root,
      plane.eye,
    );
    efb.update(
      {
        flight,
        nav,
        crew,
        ops,
        start: setup.start,
        kind: kindNow(),
        look: setup.look,
        rate: S.rate,
        xr,
        swapped: swapped(),
        muted: sound.muted,
        lights: input.lights,
        weather: setup.weather,
        time: setup.time,
        hour: hourNow(),
        clouds: setup.clouds,
        pick: input.pickStick,
        flood: S.flood,
        sharp: setup.sharp,
        stats: xr ? stats : '',
        draft,
      },
      dt,
    );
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
      frames++;
      if ((since += clock.getDelta()) > 2) {
        const b = renderer.xr.getBaseLayer() as XRProjectionLayer & XRWebGLLayer;
        stats = `${Math.round(frames / since)} pictures a second  ·  ${Math.round((b?.textureWidth ?? b?.framebufferWidth ?? 0) * STEPS[governor.step][0])} px, step ${governor.step}  ·  ${(work / frames).toFixed(1)} ms work  ·  sharp screens ${panes.count || panes.why}`;
        frames = since = work = 0;
      }
      if (S.recenterIn > 0 && --S.recenterIn === 0) {
        input.recenter();
        applyStep(renderer, governor.step);
      }
      if (S.flying && S.recenterIn <= 0 && governor.frame(clock.getDelta(), 72)) applyStep(renderer, governor.step);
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
      hud.textContent = !S.flying
        ? ''
        : `${t.ias.toFixed(0)} kt   ${t.altFt.toFixed(0)} ft   ${t.vsFpm.toFixed(0)} fpm   ${(t.power * 100).toFixed(0)}%${plane.liner ? `   flaps ${['0', '1', '2', '3', 'FULL'][flight.ctl.flaps]}   gear ${t.gear > 0.5 ? 'down' : 'up'}${flight.ctl.rev > 0 ? '   REVERSE' : ''}${flight.ctl.spoiler > 0 ? '   SPEED BRAKE' : ''}` : plane.jet ? `${t.ab > 0.03 ? ' AB' : ''}   M ${t.mach.toFixed(2)}   ${t.g.toFixed(1)} g   gear ${t.gear > 0.5 ? 'down' : 'up'}` : `   flaps ${t.flapDeg.toFixed(0)}°`}${flight.ctl.park ? '   PARK BRAKE (P)' : ''}${nav.plan && !t.onGround ? `   runway ${t.dme.toFixed(1)} NM` : ''}${S.rate > 1 ? `   TIME x${S.rate}` : ''}`;
    }
    {
      // hearing: which way the head points, in the aircraft's own axes
      const kind = plane.liner ? 'a320' : plane.jet ? 'f22' : 'c172'; // `choice` runs ahead while loading
      const eyes = xr ? renderer.xr.getCamera() : camera;
      turnIn.copy(flight.q).invert();
      eyes.getWorldDirection(look).applyQuaternion(turnIn);
      up.setFromMatrixColumn(eyes.matrixWorld, 1).normalize().applyQuaternion(turnIn);
      if (live) sound.say(alerts.step(dt, flight, kind, clearance(flight)));
      sound.update({
        flight,
        kind,
        outside: S.view === 'chase',
        look,
        up,
        dt,
        stall: alerts.stall,
        chime: alerts.chime,
        taxi: ops.busy,
      });
    }
    // messages that stay until the situation is resolved
    const want = flight.crashed
      ? `${flight.crashReason}  ·  ${xr ? 'A' : 'R'} to restart`
      : flight.starting > 0
        ? 'Starting…'
        : plane.liner && flight.onGround && !flight.running
          ? ops.phase === 'gate'
            ? `READY FOR PUSHBACK  ·  ${xr ? 'A button' : 'press P'}`
            : (flight as Airliner).sys.dc
              ? ''
              : 'COLD AND DARK  ·  overhead: BAT 1 and BAT 2 on'
          : ops.phase === 'gate'
            ? `PARKED  ·  ${xr ? 'A button' : 'press P'}: brake off`
            : ops.phase === 'dock'
              ? ops.stop > 1.5
                ? `STOP IN ${Math.round(ops.stop)} m`
                : 'STOP  ·  brakes'
              : !flight.running
                ? flight.fuel > 0
                  ? `ENGINE OFF  ·  ${xr ? 'X, then START ENGINE' : 'press I'}`
                  : 'OUT OF FUEL'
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
    if (ticks === 5) fly(setup.kind);
    followSun(dt);
    depth.split = S.view === 'cockpit';
    depth.near = depth.split ? worldNear(t.agl, t.onGround) : plane.chaseSpan * 0.12;
    if (S.flying) world.probe.update(dt, flight.pos, t.agl, [plane.model.root]);
    if (xr) panes.update(plane.model.root, plane.ac.rig);
    renderer.render(scene, camera);
    if (!xr && lens) lens.draw(sky.night.value);
    // each cockpit is photographed once for the reflections in its own windows
    if (ticks === 0 || ticks === 2 || ticks === 4 || ticks === 7)
      captureRoom(renderer, scene, plane.model.root, plane.jet && !plane.liner ? [jet.cabin.hud.mesh] : []);
    if (S.reflect && ticks >= 8) {
      S.reflect = false;
      const hide = [
        ...(plane.jet && !plane.liner ? [jet.cabin.hud.mesh] : []),
        strip,
        mist.mesh,
        efb.root,
        ...(mate ? [mate.root] : []),
        ...(me ? [me.root] : []),
      ];
      captureRoom(
        renderer,
        scene,
        plane.model.root,
        hide.filter((o) => o !== mate?.root),
        true,
      );
      mirrorRoom(renderer, scene, plane.model.cabin.root, plane.eye, world.cabinEnv, hide);
    }
    work += performance.now() - began;
    if (ticks < 8 && ++ticks === 8) {
      ready();
      if (hourNow() !== 'day') daylight();
      world.setClouds(coverNow());
    }
  });
  (window as any).__sim = {
    city,
    heightAt,
    airfields,
    S,
    input,
    instruments,
    scene,
    camera,
    renderer,
    world,
    efb,
    nav,
    crew,
    ops,
    traffic,
    setup,
    begin,
    sound,
    alerts,
    planes,
    fly,
    get flight() {
      return flight;
    },
    panes,
    solids,
    move,
    get mate() {
      return mate;
    },
    get me() {
      return me;
    },
    reachFor,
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

boot().catch((e) => {
  console.error(e);
  msgEl.textContent = `Could not load: ${e.message}`;
  msgEl.style.opacity = '1';
});
