// Input. In VR both controllers are read straight from the XR session every frame (no cached connection state), hold the
// real cockpit controls with the grip button and feel them through haptics. Keyboard fallback for desktop.
import * as THREE from 'three';
import type { Aircraft } from '../cockpit/aircraft';
import type { PokeTarget } from '../cockpit/cabin';
import type { ControlId } from '../cockpit/layout';
import type { Hold } from '../cockpit/crew';
import type { Hand } from '../cockpit/hands';
import type { Panel, Touch } from '../cockpit/panel';
import {
  deckFlapsGrip,
  deckGearGrip,
  deckStickGrip,
  flapsGrip,
  gearGrip,
  JET,
  jetThrottleGrip,
  LINER,
  mixtureGrip,
  spoilerGrip,
  stickGrip,
  throttleGrip,
  thrustGrip,
  trimGrip,
  YOKE,
  yokeGrip,
} from '../cockpit/layout';
import { A320 } from '../sim/a320';
import { F22 } from '../sim/f22';
import type { Flight } from '../sim/flight';
import { Thumb } from './thumb';

type Side = 'left' | 'right';
const SIDES: Side[] = ['left', 'right'];
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const expo = (x: number, dz = 0.03) => {
  const a = Math.abs(x);
  if (a < dz) return 0;
  const v = (a - dz) / (1 - dz);
  return Math.sign(x) * (0.6 * v + 0.4 * v * v * v);
};
const stick = (v = 0, dz = 0.18) => (Math.abs(v) < dz ? 0 : (Math.sign(v) * (Math.abs(v) - dz)) / (1 - dz));

/** Controls within this distance of the hand can be grabbed; closer than NEAR feels like a direct hit. */
const REACH = 0.6,
  NEAR = 0.14;
/** Hand travel for full throttle / mixture movement: longer than the knob travel, for finer control. */
const PLUNGER_HAND = 0.13;
/** The mixture sits right beside the throttle, so it needs a deliberate grab. */
const MIXTURE_REACH = 0.1;
/** Leaning stops here unless the lock is released (trigger / Shift), like the button on the real knob. */
export const MIXTURE_GATE = 0.5;

class HandState {
  held: ControlId | null = null;
  seen = false;
  /** has been seen at all: from then on the hand stays where it was last */
  known = false;
  /** the position comes from the headset, not from a guess: a sleeping controller is put somewhere near the head */
  sure = false;
  honest = false;
  /** new place after a jump, and how long the controller has been steady there, s */
  jump = new THREE.Vector3();
  steady = 0;
  lost = 1;
  gp: Gamepad | null = null;
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  tip = new THREE.Vector3();
  rayO = new THREE.Vector3();
  rayD = new THREE.Vector3();
  onMenu = false;
  pointing = false;
  sinceHeld = 1;
  start = {
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    gear: 1,
    spoil: 0,
    rev: 0,
    ang: 0,
    roll: 0,
    pitch: 0,
    thr: 0,
    mix: 0,
    flap: 0,
    trim: 0,
  };
  btn: boolean[] = [];
  gripDown = false;
  trigDown = false;
  tick = 0;
  buzz = 0;
  aim: PokeTarget | null = null;
  /** switch the ray is on right now, and since when, ms */
  near: PokeTarget | null = null;
  since = 0;
  turn = 1;
  /** switch or knob under the fingertip */
  poke: PokeTarget | null = null;
  armed = false;
  /** how far the fingertip is behind the surface it touches: the drawn hand stops there */
  deep = 0;
  out = new THREE.Vector3();
  /** knob being pinched, hand attitude at the last frame, and turn not yet used up */
  knob: PokeTarget | null = null;
  was = new THREE.Quaternion();
  twist = 0;
  /** finger bend: fist, thumb, index */
  curl = [0.2, 0.1, 0.2];
  /** rudder and power on the thumbstick */
  readonly thumb = new Thumb();
  /** place of a hand on the throttle when its thumb began to steer; null once it has really moved */
  rest: number | null = null;
  /** the reference of the lever at that moment */
  restRef = 0;
  constructor(readonly side: Side) {}
}

const _m = new THREE.Matrix4(),
  _p = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _s = new THREE.Vector3(),
  _e = new THREE.Euler(),
  _e2 = new THREE.Vector3(),
  OUT = new THREE.Vector3(0, 0, 1);
// fist around an upright yoke horn: grip-space x -> x, y -> aft, z -> down
const HORN_POSE = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)),
);

export type Action =
  | 'rwy'
  | 'final'
  | 'view'
  | 'center'
  | 'start'
  | 'park'
  | 'lights'
  | 'range'
  | 'menu'
  | 'gear'
  | 'plane'
  | 'side'
  | 'stick'
  | 'cold'
  | 'guide'
  | 'sound'
  | 'airport';
/** Everything the input code needs from the aircraft being flown. */
export interface Plane {
  /** side stick and jet throttles (F-22 and A320) */
  jet: boolean;
  /** A320: thrust lever detents, reverse, speed brake, switches that can be pointed at */
  liner?: boolean;
  ac: Pick<Aircraft, 'rig' | 'hands'>;
  flight: Flight;
  targets: PokeTarget[];
  eye: THREE.Vector3;
  /** chase camera: height and distance */
  chase: [number, number];
  controls: ControlId[];
}
interface Options extends Plane {
  renderer: THREE.WebGLRenderer;
  camera: THREE.Camera;
  /** pop-up panels, topmost first */
  panels: Panel[];
  onAction: (id: string) => void;
  onTurn: (id: string, by: number) => void;
}

export class Input {
  yokeRoll = 0;
  yokePitch = 0;
  flapLever = 0;
  gearLever = 1;
  /** switch each pointer is on */
  aims: Record<Side | 'mouse' | 'stick', PokeTarget | null> = { left: null, right: null, mouse: null, stick: null };
  /** the right thumbstick picks and works switches; otherwise it flies like the left one */
  pickStick = true;
  /** the knob the right thumbstick is turning */
  turning = false;
  /** outside lights with a switch of their own */
  ext = { nav: true, beacon: true, strobe: true, taxi: false };
  lights = false;
  debugText = '';
  hands: Record<Side, HandState> = { left: new HandState('left'), right: new HandState('right') };
  private rudder = 0;
  private keys = new Set<string>();
  private kb = { roll: 0, pitch: 0, rud: 0 };
  /** the throttle stops at the afterburner step until it is let go and pushed again */
  private pastGate = false;

  constructor(private o: Options) {
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => this.keys.clear());
  }

  /** where stick or yoke is drawn: with the hands, or moved by the autopilot */
  showRoll = 0;
  showPitch = 0;
  mateFlies = false;
  show(dt: number, auto: boolean) {
    const c = this.o.flight.ctl,
      e = (this.o.flight as unknown as { eff?: { roll: number; pitch: number } }).eff,
      free = !this.onYoke().length && Math.abs(this.yokeRoll) + Math.abs(this.yokePitch) < 0.02,
      // the A320's stick stays still under its autopilot; a little movement shows the copilot is flying
      r = free && auto ? (this.o.liner ? (e?.roll ?? 0) * 0.4 : c.ail) : this.yokeRoll,
      p = free && auto ? (this.o.liner ? (e?.pitch ?? 0) * 0.4 : c.elev) : this.yokePitch,
      k = free ? 1 - Math.exp(-dt * 6) : 1;
    this.showRoll += (clamp(r, -1, 1) - this.showRoll) * k;
    this.showPitch += (clamp(p, -1, 1) - this.showPitch) * k;
  }

  /** Let go of everything, e.g. before the controls change sides. */
  letGo() {
    for (const s of SIDES) if (this.hands[s].held) this.release(this.hands[s]);
    this.yokeRoll = this.yokePitch = 0;
  }

  /** Take over another aircraft. */
  use(p: Plane) {
    for (const s of SIDES) {
      const h = this.hands[s];
      h.held = h.knob = h.poke = h.aim = null;
    }
    this.aims.stick = null;
    this.turning = false;
    Object.assign(this.o, p);
    this.yokeRoll = this.yokePitch = this.flapLever = 0;
    this.gearLever = p.flight.ctl.gearDown ? 1 : 0;
  }

  // ---------- haptics ----------
  private pulse(h: HandState, strength: number, ms: number) {
    const gp = h.gp as any;
    const i = clamp(strength, 0, 1);
    try {
      const a = gp?.hapticActuators?.[0];
      if (a?.pulse) a.pulse(i, ms);
      else gp?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: i, weakMagnitude: i });
    } catch {
      /* haptics are optional */
    }
  }
  private pulseAll(i: number, ms: number) {
    for (const s of SIDES) if (this.hands[s].seen) this.pulse(this.hands[s], i, ms);
  }

  // ---------- views ----------
  recenter() {
    // use the viewer pose: three's camera object can sit on one eye instead of between them
    const xr = this.o.renderer.xr,
      rig = this.o.ac.rig,
      ref = xr.getReferenceSpace(),
      head = xr.isPresenting && ref ? xr.getFrame()?.getViewerPose(ref) : null;
    if (head) _m.fromArray(head.transform.matrix);
    else _m.compose(this.o.camera.position, this.o.camera.quaternion, _s.set(1, 1, 1));
    _m.decompose(_p, _q, _s);
    _e.setFromQuaternion(_q, 'YXZ');
    rig.rotation.set(0, -_e.y, 0);
    _p.applyEuler(rig.rotation);
    rig.position.copy(this.o.eye).sub(_p);
    rig.updateMatrix();
  }
  setChase() {
    const r = this.o.ac.rig;
    r.rotation.set(0, 0, 0);
    r.position.set(0, ...this.o.chase);
    r.updateMatrix();
  }
  setCockpitDesktop() {
    const r = this.o.ac.rig;
    r.rotation.set(0, 0, 0);
    r.position.copy(this.o.eye);
    r.updateMatrix();
  }

  act(id: string) {
    this.o.onAction(id);
  }
  turn(id: string, by: number) {
    this.o.onTurn(id, by);
  }

  private key(e: KeyboardEvent, down: boolean) {
    if (e.repeat && down) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    if (!down && (k === ';' || k === ':' || k === 'Shift')) for (const x of [';', ':']) this.keys.delete(x);
    if (!down) return;
    const c = this.o.flight.ctl;
    if (k === 'f') c.flaps = Math.min(this.o.liner ? 4 : 3, c.flaps + 1);
    if (this.o.liner) {
      if (k === 'k') c.spoiler = c.spoiler > 0.9 ? 0 : c.spoiler + 0.5;
      const id = { n: 'ap:ap', j: 'ap:athr', h: 'ap:appr' }[k];
      if (id) this.o.onAction(id);
    }
    if (k === 'v') c.flaps = Math.max(0, c.flaps - 1);
    const act: Record<string, Action> = {
      p: 'park',
      l: 'lights',
      r: 'rwy',
      t: 'final',
      c: 'view',
      i: 'start',
      m: 'range',
      x: 'menu',
      g: 'gear',
      z: 'side',
      u: 'guide',
      o: 'sound',
    };
    if (act[k]) this.o.onAction(act[k]);
    if (k.startsWith('Arrow') || k === ' ') e.preventDefault();
  }

  // ---------- grabbing ----------
  private gripPoint(id: ControlId, out: THREE.Vector3, side: Side) {
    const c = this.o.flight.ctl;
    if (this.o.liner) {
      if (id === 'yoke') return deckStickGrip(this.yokeRoll, this.yokePitch, out);
      if (id === 'throttle') return thrustGrip(c.thr, c.rev, out);
      if (id === 'flaps') return deckFlapsGrip(this.flapLever, out);
      if (id === 'spoiler') return spoilerGrip(c.spoiler, out);
      if (id === 'gear') return deckGearGrip(this.gearLever, out);
    }
    if (this.o.jet) {
      if (id === 'yoke') return stickGrip(this.yokeRoll, this.yokePitch, out);
      if (id === 'throttle') return jetThrottleGrip(c.thr, out);
    }
    if (id === 'gear') return gearGrip(this.gearLever, out);
    if (id === 'yoke') return yokeGrip(side, this.yokeRoll, this.yokePitch, out);
    if (id === 'throttle') return throttleGrip(c.thr, out);
    if (id === 'mixture') return mixtureGrip(c.mix, out);
    if (id === 'trim') return trimGrip(out);
    return flapsGrip(this.flapLever, out);
  }
  private onYoke = () => SIDES.map((s) => this.hands[s]).filter((h) => h.held === 'yoke');

  /** Nearest control that may be grabbed, and how far it is. */
  private inReach(h: HandState): [ControlId | null, number] {
    const other = this.hands[h.side === 'left' ? 'right' : 'left'];
    let best: ControlId | null = null,
      bd = REACH;
    for (const id of this.o.controls) {
      if ((id !== 'yoke' || this.o.jet) && other.held === id) continue;
      const d = this.gripPoint(id, _p, h.side).distanceTo(h.pos);
      if (
        (id === 'mixture' || id === 'gear' || id === 'spoiler' || (this.o.liner && id === 'flaps')) &&
        d > MIXTURE_REACH
      )
        continue;
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return [best, bd];
  }
  private tryGrab(h: HandState) {
    const [best, bd] = this.inReach(h);
    if (!best) return this.pulse(h, 0.1, 25);
    h.poke = null;
    h.held = best;
    h.tick = NaN;
    for (const x of best === 'yoke' ? this.onYoke() : [h]) this.rebase(x);
    this.pulse(h, bd < NEAR ? 0.7 : 0.4, 45);
  }
  /** Take the current control position as the new reference, so changing hands never moves a control. */
  private rebase(h: HandState) {
    const c = this.o.flight.ctl,
      s = h.start;
    s.pos.copy(h.pos);
    s.quat.copy(h.quat);
    h.rest = h.restRef = h.pos.z;
    s.ang = Math.atan2(h.pos.y - YOKE.cy, h.pos.x - YOKE.cx);
    Object.assign(s, {
      roll: this.yokeRoll,
      pitch: this.yokePitch,
      thr: c.thr,
      mix: c.mix,
      flap: this.flapLever,
      trim: c.trim,
      gear: this.gearLever,
      spoil: c.spoiler,
      rev: c.rev,
    });
    this.pastGate = this.o.liner ? c.thr <= 0 : c.thr >= F22.gate;
  }
  private release(h: HandState) {
    const was = h.held;
    h.held = null;
    if (was === 'yoke') this.onYoke().forEach((x) => this.rebase(x));
    if (was === 'flaps') this.flapLever = Math.round(this.flapLever);
    if (was === 'gear') this.gearLever = this.o.flight.ctl.gearDown ? 1 : 0;
  }

  // ---------- per frame ----------
  /**
   * A controller that was put down falls asleep: its position is then only guessed, somewhere near the head. Such positions
   * do not count, and after waking up the hand moves only once the controller is steady at its new place.
   */
  private trust(h: HandState, pose: XRPose | null | undefined, dt: number) {
    // some browsers call every position a guess: believe that only where a real one has been seen
    if (pose && !pose.emulatedPosition) h.honest = true;
    if (!pose || (pose.emulatedPosition && h.honest)) {
      h.lost += dt;
      h.steady = 0;
      return false;
    }
    _m.fromArray(pose.transform.matrix).premultiply(this.o.ac.rig.matrix).decompose(_p, _q, _s);
    const far = _p.distanceTo(h.pos);
    if (!h.known || (h.lost < 0.2 && far < 0.3)) {
      h.known = true;
      h.lost = h.steady = 0;
      return true;
    }
    h.lost = Math.max(h.lost, 0.2);
    h.steady = _p.distanceTo(h.jump) < 0.12 ? h.steady + dt : 0;
    h.jump.copy(_p);
    if (h.steady < 0.1) return false;
    h.lost = h.steady = 0;
    return true;
  }
  /** What a hand holds on to, for drawing it; null when it is free. */
  holdOf(side: Side, id: ControlId | null = this.hands[side].held): Hold | null {
    if (!id) return null;
    const at = this.gripPoint(id, new THREE.Vector3(), side);
    if (id === 'yoke') {
      const axis = new THREE.Vector3(0, 1, 0);
      if (this.o.jet) axis.applyEuler(_e.set(this.yokePitch * JET.stickTilt, 0, -this.yokeRoll * JET.stickTilt, 'XYZ'));
      else axis.applyAxisAngle(_s.set(0, 0, 1), -this.yokeRoll * YOKE.rollMax);
      // high on the side stick of the airliner, with the thumb next to its button
      if (this.o.liner) at.addScaledVector(axis, 0.024);
      return { at, grip: 'post', axis };
    }
    return { at, grip: !this.o.jet && id !== 'throttle' ? 'pinch' : 'over' };
  }
  private readSources(dt: number) {
    const xr = this.o.renderer.xr,
      session = xr.getSession(),
      frame = xr.isPresenting ? xr.getFrame() : null,
      ref = xr.getReferenceSpace();
    for (const s of SIDES) this.hands[s].seen = false;
    if (!session || !frame || !ref) return;
    for (const src of session.inputSources) {
      if (src.handedness === 'none' || !src.gamepad || src.hand) continue;
      const h = this.hands[src.handedness];
      const pose = frame.getPose(src.gripSpace ?? src.targetRaySpace, ref);
      h.gp = src.gamepad;
      h.seen = true; // buttons keep working during a short tracking loss
      h.sure = this.trust(h, pose, dt);
      if (!h.sure) continue;
      _m.fromArray(pose.transform.matrix).premultiply(this.o.ac.rig.matrix).decompose(h.pos, h.quat, _s);
      h.tip.copy(this.o.ac.hands[h.side].tip).applyQuaternion(h.quat).add(h.pos);
      const ray = frame.getPose(src.targetRaySpace, ref);
      if (ray) {
        _m.fromArray(ray.transform.matrix).premultiply(this.o.ac.rig.matrix).decompose(h.rayO, _q, _s);
        h.rayD.set(0, 0, -1).applyQuaternion(_q);
      }
    }
  }

  update(dt: number) {
    const { flight: f, ac, targets } = this.o,
      c = f.ctl;
    let push = 0, // rate demand on the throttle from thumbstick and keys
      thumbRud = 0,
      brake = 0;
    this.readSources(dt);
    for (const p of this.o.panels) p.beginFrame();

    for (const side of SIDES) {
      const h = this.hands[side],
        mesh = ac.hands[side];
      mesh.visible = h.known;
      if (!h.seen) {
        h.lost += dt;
        if (h.held) this.release(h);
        h.knob = h.poke = this.aims[side] = null;
        h.gripDown = false;
        h.sure = false;
        h.thumb.clear();
        continue;
      }
      const b = h.gp.buttons,
        ax = h.gp.axes,
        grip = (b[1]?.value ?? 0) > (h.gripDown ? 0.3 : 0.5) || !!b[1]?.pressed,
        trig = b[0]?.value ?? 0;
      const edge = (i: number) => {
        const v = !!b[i]?.pressed,
          r = v && !h.btn[i];
        h.btn[i] = v;
        return r;
      };
      const click = trig > 0.6 && !h.trigDown,
        gripped = grip && !h.gripDown;
      h.trigDown = trig > (h.trigDown ? 0.4 : 0.6);
      // a pointing hand is often a closed one: next to a switch or the tablet it touches instead of grabbing
      const knobAt = h.poke?.turn ? h.poke : this.aims[side]?.turn ? this.aims[side] : null;
      if (knobAt && !h.held && (gripped || click)) this.pinch(h, knobAt);
      // but a hand that is on a lever takes the lever
      else if (gripped && ((!h.poke && !h.onMenu) || this.inReach(h)[1] < 0.075)) this.tryGrab(h);
      if (h.knob && !grip && !h.trigDown) {
        h.knob = null;
        this.pulse(h, 0.2, 12);
      }
      if (!grip && h.gripDown && h.held) this.release(h);
      h.gripDown = grip;
      h.sinceHeld = h.held ? 0 : h.sinceHeld + dt;
      if (h.knob) this.twistKnob(h);
      else {
        this.useMenu(h, click);
        this.aimAt(h, click, grip);
      }
      const busy = h.onMenu || !!h.knob || !!h.poke || !!this.aims[side];
      if (f.crashed && click && !busy) this.o.onAction('rwy');
      if (trig > 0.08 && !busy && h.held !== 'mixture') brake = Math.max(brake, trig);

      const knob = h.knob ?? (h.poke?.turn ? h.poke : this.aims[side]?.turn ? this.aims[side] : null);
      if (knob) this.stickKnob(h, knob, dt);
      const sx = knob ? 0 : stick(ax[2]),
        sy = knob ? 0 : stick(ax[3]),
        lower = edge(4),
        upper = edge(5),
        stickClick = edge(3);
      if (knob) h.thumb.clear();
      else h.thumb.read(ax[2] ?? 0, ax[3] ?? 0, dt);
      if (lower && f.crashed) this.o.onAction('rwy');
      else if (side === 'right') {
        if (lower) {
          // in the jet the same button works the landing gear once airborne
          this.o.onAction(this.o.jet && !f.onGround ? 'gear' : 'park');
          this.pulse(h, 0.4, 30);
        }
        if (upper) this.o.onAction('view');
        if (this.pickStick) this.pickWith(h, sx, sy, stickClick, dt);
        else if (stickClick) this.o.onAction('start');
        if (this.pickStick) {
          /* the left thumbstick has throttle and rudder */
        } else if (this.o.jet) {
          // no trim in the jet: both thumbsticks work throttle and rudder, whichever hand flies
          push += h.thumb.power;
          thumbRud += h.thumb.yaw;
        } else if (sy && h.held !== 'trim') this.setTrim(h, c.trim - sy * 0.25 * dt);
      } else {
        if (lower) {
          this.o.onAction('menu');
          this.pulse(h, 0.4, 30);
        }
        if (upper) this.o.onAction('center');
        if (stickClick) this.o.onAction('guide');
        thumbRud += h.thumb.yaw;
        push += h.thumb.power;
      }
      if (h.held === 'throttle') this.steadyLever(h);
      if (h.held) this.hold(h, dt, trig > 0.5);
      if (!h.knob) this.pokeTest(h, targets);
      this.poseHand(h, mesh, grip, trig, dt);
    }

    // keyboard
    const K = this.keys,
      kb = this.kb,
      key = (a: string, b: string) => (K.has(a) ? 1 : 0) - (K.has(b) ? 1 : 0),
      ramp = (cur: number, tgt: number, up: number, back: number) => {
        const r = (tgt ? up : back) * dt;
        return cur + clamp(tgt - cur, -r, r);
      };
    kb.roll = ramp(kb.roll, key('ArrowRight', 'ArrowLeft'), 2.2, 5);
    kb.pitch = ramp(kb.pitch, key('ArrowDown', 'ArrowUp'), 1.4, 5);
    kb.rud = ramp(kb.rud, key('d', 'a'), 3, 6);
    push += key('w', 's');
    if (!SIDES.some((s) => this.hands[s].held === 'throttle')) this.pushThrottle(clamp(push, -1, 1), dt);
    if (!this.o.jet) c.trim = clamp(c.trim + key(']', '[') * 0.2 * dt, -1, 1);
    if (!this.o.jet && K.has("'")) c.mix = clamp(c.mix + 0.4 * dt, 0, 1);
    if (this.o.jet) c.mix = 1;
    else if (K.has(':')) c.mix = clamp(c.mix - 0.4 * dt, 0, 1);
    else if (K.has(';')) c.mix = Math.min(c.mix, Math.max(MIXTURE_GATE, c.mix - 0.4 * dt));
    if (K.has('b')) brake = 1;

    if (!this.onYoke().length) {
      if (Math.abs(kb.roll) + Math.abs(kb.pitch) > 0.001) {
        this.yokeRoll = kb.roll;
        this.yokePitch = kb.pitch * (this.o.jet && K.has('Shift') ? 1 : this.o.jet ? 0.88 : 0.7);
      } else {
        const k = Math.exp(-9 * dt); // air loads centre a released yoke
        this.yokeRoll = Math.abs(this.yokeRoll) < 0.002 ? 0 : this.yokeRoll * k;
        this.yokePitch = Math.abs(this.yokePitch) < 0.002 ? 0 : this.yokePitch * k;
      }
    }
    if (!SIDES.some((s) => this.hands[s].held === 'flaps'))
      this.flapLever += (c.flaps - this.flapLever) * Math.min(1, dt * 12);
    if (!SIDES.some((s) => this.hands[s].held === 'gear'))
      this.gearLever += ((c.gearDown ? 1 : 0) - this.gearLever) * Math.min(1, dt * 10);
    this.rudder += ((Math.abs(kb.rud) > 0.001 ? kb.rud : thumbRud) - this.rudder) * Math.min(1, dt * 10);

    c.ail = expo(this.yokeRoll);
    c.elev = expo(this.yokePitch);
    c.rud = expo(clamp(this.rudder, -1, 1), 0.02);
    c.brakeL = c.brakeR = brake;
    if (brake > 0.6 && (!this.o.jet || f.onGround)) c.park = false;

    this.debugText = SIDES.map((s) => {
      const h = this.hands[s];
      return h.seen
        ? `${s[0].toUpperCase()} grip ${(h.gp.buttons[1]?.value ?? -1).toFixed(2)} trg ${(h.gp.buttons[0]?.value ?? -1).toFixed(2)} ${h.held ?? '-'}`
        : `${s[0].toUpperCase()} not connected`;
    }).join('   |   ');

    for (const e of f.events) {
      if (e.type === 'touchdown') this.pulseAll(clamp(-e.vs / 3, 0.25, 1), 160);
      else this.pulseAll(1, 700);
    }
    f.events.length = 0;
  }

  private setTrim(h: HandState, v: number) {
    const c = this.o.flight.ctl;
    c.trim = clamp(v, -1, 1);
    const n = Math.floor(c.trim * 25);
    if (n !== h.tick) {
      h.tick = n;
      this.pulse(h, 0.22, 12); // knurled wheel ticking past the finger
    }
  }

  private pushThrottle(rate: number, dt: number) {
    const c = this.o.flight.ctl;
    if (!rate) {
      this.pastGate = this.o.liner ? c.thr <= 0 : c.thr >= F22.gate - 1e-3;
      this.armed = true;
      return;
    }
    if (this.o.liner) return this.pushLevers(rate, dt);
    const was = c.thr;
    c.thr = clamp(c.thr + rate * 0.35 * dt, 0, 1);
    if (this.o.jet && !this.pastGate && was <= F22.gate && c.thr > F22.gate) c.thr = F22.gate;
  }

  private armed = true;
  private flick = { t: 0, n: 0, idle: 0 };
  /** Thumbstick or keys on the A320 thrust levers: they rest in each detent until released and pushed again. */
  private pushLevers(rate: number, dt: number) {
    const c = this.o.flight.ctl,
      was = c.thr;
    if (c.rev > 0 || (rate < 0 && c.thr <= 0 && this.o.flight.onGround && this.pastGate)) {
      c.rev = clamp(c.rev - rate * 0.9 * dt, 0, 1);
      return;
    }
    c.thr = clamp(c.thr + rate * 0.35 * dt, 0, 1);
    for (const g of [A320.clb, A320.mct]) {
      if (Math.abs(was - g) < 1e-6 && this.armed) continue;
      if ((was - g) * (c.thr - g) < 0 || (Math.abs(was - g) < 1e-6 && !this.armed)) {
        c.thr = g;
        this.armed = false;
        this.pulseAll(0.4, 25);
        return;
      }
    }
  }

  /** Hand on the A320 thrust levers: detents hold the lever, idle to reverse only on the ground. */
  private holdLevers(h: HandState) {
    const c = this.o.flight.ctl,
      s = h.start;
    let v = s.thr - s.rev * 0.3 - (h.pos.z - s.pos.z) / 0.24;
    for (const g of [0, A320.clb, A320.mct]) if (Math.abs(v - g) < 0.035) v = g;
    const n =
      v < 0 ? -1 : v === 0 ? 0 : v === A320.clb ? 21 : v === A320.mct ? 22 : v >= 1 ? 23 : 1 + Math.floor(v * 10);
    if (n !== h.tick) {
      if (!Number.isNaN(h.tick)) this.pulse(h, n >= 21 || n <= 0 ? 0.8 : 0.15, n >= 21 || n <= 0 ? 45 : 14);
      h.tick = n;
    }
    c.thr = clamp(v, 0, 1);
    c.rev = this.o.flight.onGround ? clamp((-v - 0.05) / 0.25, 0, 1) : 0;
  }

  /**
   * Point at a switch: the ray picks the nearest one, the trigger works it. The right trigger always stays a brake
   * while the right thumbstick is the one that picks switches.
   */
  private aimAt(h: HandState, click: boolean, grip: boolean) {
    this.aims[h.side] = h.poke;
    if (h.poke) return;
    if (h.held || h.onMenu || grip || h.sinceHeld < 0.3 || (h.side === 'right' && this.pickStick)) {
      h.aim = h.near = null;
      return;
    }
    // a switch lights up once the hand has rested on it: a passing or trembling ray must not make rings blink
    const t = this.pick(h.rayO, h.rayD),
      now = performance.now();
    if (t !== h.near) {
      h.near = t;
      h.since = now;
    }
    if (h.near !== h.aim && now - h.since > (h.aim ? 180 : 260)) {
      h.aim = h.near;
      if (h.aim) this.pulse(h, 0.12, 10);
    }
    this.aims[h.side] = h.aim;
    if (!t || t !== h.aim) return;
    if (click && !t.turn) {
      t.hot = 0.25;
      this.pulse(h, 0.8, 30);
      this.o.onAction(t.id);
    }
  }

  // ---------- knobs ----------
  private pinch(h: HandState, t: PokeTarget) {
    h.knob = t;
    h.was.copy(h.quat);
    h.twist = 0;
    this.pulse(h, 0.6, 25);
  }
  /** One click of a knob, felt in the hand. */
  private step(h: HandState, t: PokeTarget, by: number) {
    this.o.onTurn(t.id, by);
    if (t.spin) t.spin.rotation.y -= Math.sign(by) * 0.26;
    this.pulse(h, 0.45, 12);
  }
  /** The hand turns about the knob's axis: a click every 12 degrees, bigger ones when turned fast. */
  private twistKnob(h: HandState) {
    const t = h.knob,
      n = t.n ?? OUT;
    this.aims[h.side] = t;
    _q.copy(h.quat).multiply(_q2.copy(h.was).invert());
    h.was.copy(h.quat);
    if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
    const turn = -2 * Math.atan2(_q.x * n.x + _q.y * n.y + _q.z * n.z, _q.w);
    h.twist += turn;
    const click = 0.21,
      k = Math.trunc(h.twist / click);
    if (!k) return;
    h.twist -= k * click;
    this.step(h, t, k * (Math.abs(turn) > 0.09 ? 5 : 1));
  }
  /** Thumbstick on a knob: right or up is more; hold it over to run faster. */
  private stickKnob(h: HandState, t: PokeTarget, dt: number) {
    const x = stick(h.gp.axes[2]),
      y = -stick(h.gp.axes[3]),
      v = Math.abs(x) > Math.abs(y) ? x : y;
    if (!v) {
      h.turn = 0.99;
      return;
    }
    h.turn += dt * (2.5 + 10 * Math.abs(v));
    if (h.turn < 1) return;
    h.turn = 0;
    this.step(h, t, Math.sign(v) * (Math.abs(v) > 0.92 ? 3 : 1));
  }

  // ---------- picking with the right thumbstick ----------
  /** Flick to move the highlight, press the stick to work it. On a knob: press, turn with the stick, press again. */
  private pickWith(h: HandState, sx: number, sy: number, click: boolean, dt: number) {
    const f = this.flick,
      menu = this.o.panels.find((m) => m.open && (m as { up?: boolean }).up);
    f.idle += dt;
    if (h.knob || h.poke) {
      this.aims.stick = null;
      return;
    }
    if (sx || sy || click) f.idle = 0;
    if (f.idle > 8 && !this.turning) {
      this.aims.stick = null;
      for (const m of this.o.panels) m.clearNudge();
    }
    const at = this.aims.stick;
    if (this.turning && at && !menu) {
      this.stickKnob(h, at, dt);
      if (click) {
        this.turning = false;
        this.pulse(h, 0.6, 30);
      }
      return;
    }
    this.turning = false;
    if (click) {
      const id = menu ? menu.pressNudged() : at?.id;
      if (!id) return this.moveTo(h, null, 0, 0);
      this.pulse(h, 0.8, 35);
      if (menu) this.o.onAction(id);
      else if (at.turn) this.turning = true;
      else {
        at.hot = 0.25;
        this.o.onAction(id);
      }
      return;
    }
    // one step per flick, repeating while held over
    const big = Math.max(Math.abs(sx), Math.abs(sy));
    if (big < 0.35) {
      f.t = f.n = 0;
      return;
    }
    if ((f.t -= dt) > 0) return;
    f.t = f.n++ ? 0.17 : 0.38;
    const dx = Math.abs(sx) > Math.abs(sy) ? Math.sign(sx) : 0,
      dy = dx ? 0 : Math.sign(sy);
    if (menu) {
      if (menu.nudge(dx, dy)) this.pulse(h, 0.25, 14);
    } else this.moveTo(h, at, dx, dy);
  }
  /** Next switch in a direction as the pilot sees it. Without a start: the one nearest to where the head points. */
  private moveTo(h: HandState, from: PokeTarget | null, dx: number, dy: number) {
    const eye = this.head(_e2, _q2),
      inv = _q2.clone().invert(),
      see = (p: THREE.Vector3) => {
        const v = _p.copy(p).sub(eye).applyQuaternion(inv);
        return [Math.atan2(v.x, -v.z), Math.atan2(v.y, Math.hypot(v.x, v.z))];
      };
    let [ax, ay] = from ? see(from.pos) : [0, -0.12];
    if (from && Math.hypot(ax, ay) > 0.7) {
      // looked away since: start again where the head points now
      from = null;
      [ax, ay] = [0, -0.12];
    }
    let best: PokeTarget | null = null,
      bd = Infinity;
    for (const t of this.o.targets) {
      if (t === from) continue;
      const [x, y] = see(t.pos),
        u = x - ax,
        v = y - ay,
        go = u * dx - v * dy,
        off = Math.abs(u * dy) + Math.abs(v * dx),
        d = from ? go + off * 2.4 : Math.hypot(u, v);
      if (from && (go < 0.004 || off > go * 2.2)) continue;
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (!best) return;
    this.aims.stick = best;
    this.pulse(h, 0.25, 14);
  }
  /** Eyes in the aircraft frame. */
  head(pos: THREE.Vector3, q: THREE.Quaternion) {
    const c = this.o.camera,
      xr = this.o.renderer.xr,
      ref = xr.getReferenceSpace(),
      v = xr.isPresenting && ref ? xr.getFrame()?.getViewerPose(ref) : null;
    if (v) _m.fromArray(v.transform.matrix);
    else _m.compose(c.position, c.quaternion, _s.set(1, 1, 1));
    _m.premultiply(this.o.ac.rig.matrix).decompose(pos, q, _s);
    return pos;
  }
  /** Nearest switch to a ray, both in the aircraft frame. */
  pick(o: THREE.Vector3, d: THREE.Vector3) {
    let best: PokeTarget | null = null,
      bd = 1.25;
    for (const t of this.o.targets) {
      const k = _p.copy(t.pos).sub(o).dot(d);
      if (k < 0.04 || k > 1.9) continue;
      const m = _p.addScaledVector(d, -k).length() / (t.r + k * 0.004);
      if (m < bd) {
        bd = m;
        best = t;
      }
    }
    return best;
  }

  /** Side stick: wrist angle and a little hand travel both count, as when pivoting a real grip. */
  private holdStick(h: HandState) {
    const s = h.start;
    _q.copy(h.quat).multiply(_q2.copy(s.quat).invert());
    if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
    const a = 2 * Math.asin(clamp(Math.hypot(_q.x, _q.y, _q.z), 0, 1)),
      n = Math.max(1e-6, Math.hypot(_q.x, _q.y, _q.z)),
      rx = (_q.x / n) * a,
      rz = (_q.z / n) * a;
    const p = clamp(s.pitch + rx / 0.42 + (h.pos.z - s.pos.z) / 0.14, -1, 1),
      r = clamp(s.roll - rz / 0.5 + (h.pos.x - s.pos.x) / 0.14, -1, 1);
    const stop = (now: number, was: number) => Math.abs(now) >= 1 && Math.abs(was) < 1,
      centre = (now: number, was: number) => Math.sign(now) !== Math.sign(was) && Math.abs(now) < 0.06;
    if (stop(p, this.yokePitch) || stop(r, this.yokeRoll)) this.pulse(h, 0.6, 35);
    else if (centre(p, this.yokePitch) || centre(r, this.yokeRoll)) this.pulse(h, 0.14, 12);
    this.yokePitch = p;
    this.yokeRoll = r;
  }

  /** A thumb that steers shakes the hand it belongs to: the lever in that hand stays until the hand really moves it. */
  private steadyLever(h: HandState) {
    if (!h.thumb.yaw) {
      h.rest = h.pos.z;
      h.restRef = h.start.pos.z;
    } else if (h.rest !== null) {
      const by = h.pos.z - h.rest;
      if (Math.abs(by) > 0.02) h.rest = null;
      else h.start.pos.z = h.restRef + by;
    }
  }

  /** Throttle with a step at military power: push on through it for afterburner. */
  private jetThrottle(h: HandState) {
    const g = F22.gate,
      step = 0.14,
      travel = 0.2;
    const raw0 = h.start.thr > g ? h.start.thr + step : h.start.thr,
      raw = clamp(raw0 - (h.pos.z - h.start.pos.z) / travel, 0, 1 + step),
      v = raw <= g ? raw : raw < g + step ? g : raw - step;
    const n = v > g ? 20 : v === g ? 10 : Math.floor(v * 10);
    if (n !== h.tick) {
      if (!Number.isNaN(h.tick)) this.pulse(h, n === 20 ? 1 : n === 10 ? 0.8 : 0.2, n >= 10 ? 60 : 16);
      h.tick = n;
    }
    return v;
  }

  private hold(h: HandState, dt: number, unlock: boolean) {
    const f = this.o.flight,
      c = f.ctl,
      s = h.start,
      dy = h.pos.y - s.pos.y,
      dz = h.pos.z - s.pos.z;
    const plunger = (v0: number) => {
      const v = clamp(v0 - dz / PLUNGER_HAND, 0, 1),
        n = Math.round(v * 10);
      if (n !== h.tick) {
        if (!Number.isNaN(h.tick)) this.pulse(h, n === 0 || n === 10 ? 0.7 : 0.2, 18);
        h.tick = n;
      }
      return v;
    };
    if (h.held === 'yoke' && this.o.jet) this.holdStick(h);
    else if (h.held === 'gear') {
      this.gearLever = clamp(s.gear - dy / (this.o.liner ? 0.075 : 0.055), 0, 1);
      const down = this.gearLever > 0.5;
      if (down !== c.gearDown && !(f.onGround && !down)) {
        c.gearDown = down;
        this.pulse(h, 0.9, 60);
      }
    } else if (h.held === 'yoke') {
      const hs = this.onYoke();
      if (hs[0] === h) {
        // both hands average into one yoke position
        let roll = 0,
          pitch = 0;
        for (const o of hs) {
          const a = Math.atan2(o.pos.y - YOKE.cy, o.pos.x - YOKE.cx) - o.start.ang;
          roll += (o.start.roll - Math.atan2(Math.sin(a), Math.cos(a)) / YOKE.rollMax) / hs.length;
          pitch += (o.start.pitch + (o.pos.z - o.start.pos.z) / YOKE.travel) / hs.length;
        }
        const r = clamp(roll, -1, 1),
          p = clamp(pitch, -1, 1);
        const stop = (n: number, was: number) => Math.abs(n) >= 1 && Math.abs(was) < 1,
          centre = (n: number, was: number) => Math.sign(n) !== Math.sign(was) && Math.abs(n) < 0.05;
        if (stop(r, this.yokeRoll) || stop(p, this.yokePitch)) hs.forEach((o) => this.pulse(o, 0.7, 40));
        else if (centre(r, this.yokeRoll) || centre(p, this.yokePitch)) hs.forEach((o) => this.pulse(o, 0.16, 12));
        this.yokeRoll = r;
        this.yokePitch = p;
      }
    } else if (h.held === 'throttle' && this.o.liner) this.holdLevers(h);
    else if (h.held === 'spoiler') {
      c.spoiler = clamp(s.spoil + dz / LINER.spoiler.travel, 0, 1);
      const n = Math.round(c.spoiler * 4);
      if (n !== h.tick) {
        if (!Number.isNaN(h.tick)) this.pulse(h, 0.3, 18);
        h.tick = n;
      }
    } else if (h.held === 'throttle') c.thr = this.o.jet ? this.jetThrottle(h) : plunger(s.thr);
    else if (h.held === 'mixture') {
      const was = c.mix,
        v = plunger(s.mix);
      c.mix = unlock ? v : Math.max(v, Math.min(MIXTURE_GATE, was));
      if (c.mix > v && was > c.mix) this.pulse(h, 0.9, 50); // hit the lock
    } else if (h.held === 'trim') this.setTrim(h, s.trim - dy * 3.2);
    else if (h.held === 'flaps') {
      // the A320 lever moves aft, the Cessna one down
      const v = this.o.liner ? clamp(s.flap + dz / LINER.flaps.step, 0, 4) : clamp(s.flap - dy / 0.04, 0, 3),
        n = Math.round(v);
      this.flapLever = n + (v - n) * 0.35; // detents pull the lever into the notch
      if (n !== c.flaps) {
        c.flaps = n;
        this.pulse(h, 0.8, 35);
      }
    }
    // what the airframe transmits: engine, tyres, stall buffet, aerodynamic load on the yoke
    h.buzz += dt;
    if (h.buzz > 0.085) {
      h.buzz = 0;
      const t = f.tel;
      let v = this.o.jet ? 0.02 + t.ab * 0.16 + clamp((Math.abs(t.g) - 5) / 4, 0, 1) * 0.12 : (t.rpm / 2700) * 0.07;
      if (t.onGround) v += Math.min(1, t.gs / 50) * 0.22 * (0.6 + Math.random() * 0.4);
      v += f.shake * (0.35 + Math.random() * 0.4);
      if (h.held === 'yoke' && !this.o.jet)
        v +=
          Math.max(0, Math.max(Math.abs(this.yokeRoll), Math.abs(this.yokePitch)) - 0.5) *
          0.3 *
          Math.min(1, t.ias / 90);
      if (v > 0.03) this.pulse(h, v, 95);
    }
  }

  /** Hand positioner: a holding hand is locked to its control, a free hand follows the controller. */
  private poseHand(h: HandState, mesh: Hand, grip: boolean, trig: number, dt: number) {
    const bend = (a: number, b: number, c = a) => {
      const k = 1 - Math.exp(-dt * 18);
      [a, b, c].forEach((v, i) => (h.curl[i] += (v - h.curl[i]) * k));
      mesh.curl(h.curl[0], h.curl[1], h.curl[2]);
    };
    if (!h.held) {
      mesh.position.copy(h.pos);
      mesh.quaternion.copy(h.quat);
      // a finger does not go through metal
      if (h.deep > 0 && !h.knob) mesh.position.addScaledVector(h.out, h.deep);
      if (h.knob) bend(0.75, 0.6, 0.45);
      else if (h.pointing) bend(0.9, 0.7, 0);
      else bend(grip ? 1 : 0.2 + trig * 0.3, grip ? 0.8 : 0.1);
      return;
    }
    this.gripPoint(h.held, mesh.position, h.side);
    if (h.held === 'yoke') {
      if (this.o.jet)
        mesh.quaternion
          .setFromEuler(_e.set(this.yokePitch * JET.stickTilt, 0, -this.yokeRoll * JET.stickTilt, 'XYZ'))
          .multiply(HORN_POSE);
      else {
        mesh.quaternion.setFromAxisAngle(_s.set(0, 0, 1), -this.yokeRoll * YOKE.rollMax).multiply(HORN_POSE);
        mesh.quaternion.slerp(h.quat, 0.15);
      }
      bend(1, 0.9);
    } else {
      mesh.quaternion.copy(h.quat);
      bend(0.8, 0.7);
    }
  }

  private useMenu(h: HandState, click: boolean) {
    h.onMenu = false;
    h.deep = 0;
    if (h.held) return;
    let r: Touch = { over: false, tick: false, pressed: null };
    for (const m of this.o.panels) {
      if (!m.open || r.over) continue;
      r = m.finger(h.side, h.tip);
      if (r.deep) {
        h.deep = r.deep;
        h.out.set(0, 0, 1).transformDirection(m.root.matrix);
      }
    }
    if (!r.over) for (const m of this.o.panels) if (m.open && !r.over) r = m.ray(h.side, h.rayO, h.rayD, click);
    h.onMenu = r.over;
    if (r.tick) this.pulse(h, 0.15, 12);
    if (r.pressed) {
      this.pulse(h, 0.8, 40);
      this.o.onAction(r.pressed);
    }
  }

  /**
   * Touching a switch: it lights up when the fingertip is in front of it and works when the finger goes through its face.
   * The finger has to come from the front and draw back before the next press, so brushing past does nothing.
   */
  private pokeTest(h: HandState, targets: PokeTarget[]) {
    h.pointing = h.onMenu;
    const was = h.poke;
    h.poke = null;
    if (h.held || h.onMenu || h.sinceHeld < 0.35) return;
    let bd = Infinity,
      z = 0;
    for (const t of targets) {
      const n = t.n ?? OUT,
        d = _p.copy(h.tip).sub(t.pos),
        up = d.dot(n);
      if (up > 0.06 || up < -0.045) continue;
      const side = d.addScaledVector(n, -up).length() / t.r;
      if (side > (t === was ? 1.75 : 1.3)) continue;
      // the one already under the finger keeps it, unless another is clearly closer
      const k = (t === was ? side * 0.55 : side) + Math.max(0, up) * 4;
      if (k < bd) {
        bd = k;
        z = up;
        h.poke = t;
      }
    }
    const t = h.poke;
    if (!t) {
      h.armed = false;
      h.pointing ||= targets.some((q) => q.pos.distanceToSquared(h.tip) < 0.011);
      return;
    }
    h.pointing = true;
    if (t !== was) {
      h.armed = z > 0.004;
      this.pulse(h, 0.16, 10);
    }
    if (z > 0.009) {
      if (!h.armed && t === was) this.pulse(h, 0.12, 8); // lets go again
      h.armed = true;
    } else if (z < 0.001 && h.armed) {
      h.armed = false;
      t.hot = 0.25;
      this.pulse(h, 0.9, 32);
      this.o.onAction(t.id);
    }
    if (z < 0) {
      h.deep = -z;
      h.out.copy(t.n ?? OUT);
    }
  }
}
