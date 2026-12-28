// Input. In VR both controllers are read straight from the XR session every frame (no cached connection state), hold the
// real cockpit controls with the grip button and feel them through haptics. Keyboard fallback for desktop.
import * as THREE from 'three';
import type { Aircraft } from '../cockpit/aircraft';
import type { PokeTarget } from '../cockpit/cabin';
import type { ControlId } from '../cockpit/layout';
import type { Hand } from '../cockpit/hands';
import type { Menu } from '../cockpit/menu';
import { EYE, flapsGrip, mixtureGrip, throttleGrip, trimGrip, YOKE, yokeGrip } from '../cockpit/layout';
import type { Flight } from '../sim/flight';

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
  gp: Gamepad | null = null;
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  tip = new THREE.Vector3();
  rayO = new THREE.Vector3();
  rayD = new THREE.Vector3();
  onMenu = false;
  pointing = false;
  sinceHeld = 1;
  start = { pos: new THREE.Vector3(), ang: 0, roll: 0, pitch: 0, thr: 0, mix: 0, flap: 0, trim: 0 };
  btn: boolean[] = [];
  gripDown = false;
  trigDown = false;
  tick = 0;
  buzz = 0;
  poke: PokeTarget | null = null;
  constructor(readonly side: Side) {}
}

const _m = new THREE.Matrix4(),
  _p = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _s = new THREE.Vector3(),
  _e = new THREE.Euler();
// fist around an upright yoke horn: grip-space x -> x, y -> aft, z -> down
const HORN_POSE = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)),
);

export type Action = 'rwy' | 'final' | 'view' | 'center' | 'start' | 'park' | 'lights' | 'range' | 'menu';
interface Options {
  renderer: THREE.WebGLRenderer;
  camera: THREE.Camera;
  ac: Aircraft;
  flight: Flight;
  targets: PokeTarget[];
  menu: Menu;
  onAction: (id: string) => void;
}

export class Input {
  yokeRoll = 0;
  yokePitch = 0;
  flapLever = 0;
  lights = false;
  debugText = '';
  hands: Record<Side, HandState> = { left: new HandState('left'), right: new HandState('right') };
  private rudder = 0;
  private keys = new Set<string>();
  private kb = { roll: 0, pitch: 0, rud: 0 };

  constructor(private o: Options) {
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => this.keys.clear());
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
    rig.position.copy(EYE).sub(_p);
    rig.updateMatrix();
  }
  setChase() {
    const r = this.o.ac.rig;
    r.rotation.set(0, 0, 0);
    r.position.set(0, 2.2, 12);
    r.updateMatrix();
  }
  setCockpitDesktop() {
    const r = this.o.ac.rig;
    r.rotation.set(0, 0, 0);
    r.position.copy(EYE);
    r.updateMatrix();
  }

  act(id: string) {
    this.o.onAction(id);
  }

  private key(e: KeyboardEvent, down: boolean) {
    if (e.repeat && down) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    if (!down && (k === ';' || k === ':' || k === 'Shift')) for (const x of [';', ':']) this.keys.delete(x);
    if (!down) return;
    const c = this.o.flight.ctl;
    if (k === 'f') c.flaps = Math.min(3, c.flaps + 1);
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
    };
    if (act[k]) this.o.onAction(act[k]);
    if (k.startsWith('Arrow') || k === ' ') e.preventDefault();
  }

  // ---------- grabbing ----------
  private gripPoint(id: ControlId, out: THREE.Vector3, side: Side) {
    const c = this.o.flight.ctl;
    if (id === 'yoke') return yokeGrip(side, this.yokeRoll, this.yokePitch, out);
    if (id === 'throttle') return throttleGrip(c.thr, out);
    if (id === 'mixture') return mixtureGrip(c.mix, out);
    if (id === 'trim') return trimGrip(out);
    return flapsGrip(this.flapLever, out);
  }
  private onYoke = () => SIDES.map((s) => this.hands[s]).filter((h) => h.held === 'yoke');

  private tryGrab(h: HandState) {
    const other = this.hands[h.side === 'left' ? 'right' : 'left'];
    let best: ControlId | null = null,
      bd = REACH;
    for (const id of ['yoke', 'throttle', 'mixture', 'flaps', 'trim'] as ControlId[]) {
      if (id !== 'yoke' && other.held === id) continue;
      const d = this.gripPoint(id, _p, h.side).distanceTo(h.pos);
      if (id === 'mixture' && d > MIXTURE_REACH) continue;
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    if (!best) return this.pulse(h, 0.1, 25);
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
    s.ang = Math.atan2(h.pos.y - YOKE.cy, h.pos.x - YOKE.cx);
    Object.assign(s, {
      roll: this.yokeRoll,
      pitch: this.yokePitch,
      thr: c.thr,
      mix: c.mix,
      flap: this.flapLever,
      trim: c.trim,
    });
  }
  private release(h: HandState) {
    const was = h.held;
    h.held = null;
    if (was === 'yoke') this.onYoke().forEach((x) => this.rebase(x));
    if (was === 'flaps') this.flapLever = Math.round(this.flapLever);
  }

  // ---------- per frame ----------
  private readSources() {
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
      if (!pose) continue;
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
    let thumbRud = 0,
      brake = 0;
    this.readSources();
    this.o.menu.beginFrame();

    for (const side of SIDES) {
      const h = this.hands[side],
        mesh = ac.hands[side];
      mesh.visible = h.seen;
      if (!h.seen) {
        if (h.held) this.release(h);
        h.gripDown = false;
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
      if (grip && !h.gripDown) this.tryGrab(h);
      if (!grip && h.gripDown && h.held) this.release(h);
      h.gripDown = grip;
      const click = trig > 0.6 && !h.trigDown;
      h.trigDown = trig > (h.trigDown ? 0.4 : 0.6);
      h.sinceHeld = h.held ? 0 : h.sinceHeld + dt;
      this.useMenu(h, click);
      if (f.crashed && click && !h.onMenu) this.o.onAction('rwy');
      if (trig > 0.08 && !h.onMenu && h.held !== 'mixture') brake = Math.max(brake, trig);

      const sx = stick(ax[2]),
        sy = stick(ax[3]),
        lower = edge(4),
        upper = edge(5),
        stickClick = edge(3);
      if (lower && f.crashed) this.o.onAction('rwy');
      else if (side === 'right') {
        if (lower) {
          this.o.onAction('park');
          this.pulse(h, 0.4, 30);
        }
        if (upper) this.o.onAction('view');
        if (stickClick) this.o.onAction('start');
        if (sy && h.held !== 'trim') this.setTrim(h, c.trim - sy * 0.25 * dt);
      } else {
        if (lower) {
          this.o.onAction('menu');
          this.pulse(h, 0.4, 30);
        }
        if (upper) this.o.onAction('center');
        thumbRud = sx;
        if (sy && h.held !== 'throttle') c.thr = clamp(c.thr - sy * 0.35 * dt, 0, 1);
      }
      if (h.held) this.hold(h, dt, trig > 0.5);
      this.pokeTest(h, targets, grip);
      this.poseHand(h, mesh, grip, trig);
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
    c.thr = clamp(c.thr + key('w', 's') * 0.35 * dt, 0, 1);
    c.trim = clamp(c.trim + key(']', '[') * 0.2 * dt, -1, 1);
    if (K.has("'")) c.mix = clamp(c.mix + 0.4 * dt, 0, 1);
    if (K.has(':')) c.mix = clamp(c.mix - 0.4 * dt, 0, 1);
    else if (K.has(';')) c.mix = Math.min(c.mix, Math.max(MIXTURE_GATE, c.mix - 0.4 * dt));
    if (K.has('b')) brake = 1;

    if (!this.onYoke().length) {
      if (Math.abs(kb.roll) + Math.abs(kb.pitch) > 0.001) {
        this.yokeRoll = kb.roll;
        this.yokePitch = kb.pitch * 0.7;
      } else {
        const k = Math.exp(-9 * dt); // air loads centre a released yoke
        this.yokeRoll = Math.abs(this.yokeRoll) < 0.002 ? 0 : this.yokeRoll * k;
        this.yokePitch = Math.abs(this.yokePitch) < 0.002 ? 0 : this.yokePitch * k;
      }
    }
    if (!SIDES.some((s) => this.hands[s].held === 'flaps'))
      this.flapLever += (c.flaps - this.flapLever) * Math.min(1, dt * 12);
    this.rudder += ((Math.abs(kb.rud) > 0.001 ? kb.rud : thumbRud) - this.rudder) * Math.min(1, dt * 10);

    c.ail = expo(this.yokeRoll);
    c.elev = expo(this.yokePitch);
    c.rud = expo(this.rudder, 0.02);
    c.brakeL = c.brakeR = brake;
    if (brake > 0.6) c.park = false;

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
    if (h.held === 'yoke') {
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
    } else if (h.held === 'throttle') c.thr = plunger(s.thr);
    else if (h.held === 'mixture') {
      const was = c.mix,
        v = plunger(s.mix);
      c.mix = unlock ? v : Math.max(v, Math.min(MIXTURE_GATE, was));
      if (c.mix > v && was > c.mix) this.pulse(h, 0.9, 50); // hit the lock
    } else if (h.held === 'trim') this.setTrim(h, s.trim - dy * 3.2);
    else if (h.held === 'flaps') {
      const v = clamp(s.flap - dy / 0.04, 0, 3),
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
      let v = (t.rpm / 2700) * 0.07;
      if (t.onGround) v += Math.min(1, t.gs / 50) * 0.22 * (0.6 + Math.random() * 0.4);
      v += f.shake * (0.35 + Math.random() * 0.4);
      if (h.held === 'yoke')
        v +=
          Math.max(0, Math.max(Math.abs(this.yokeRoll), Math.abs(this.yokePitch)) - 0.5) *
          0.3 *
          Math.min(1, t.ias / 90);
      if (v > 0.03) this.pulse(h, v, 95);
    }
  }

  /** Hand positioner: a holding hand is locked to its control, a free hand follows the controller. */
  private poseHand(h: HandState, mesh: Hand, grip: boolean, trig: number) {
    if (!h.held) {
      mesh.position.copy(h.pos);
      mesh.quaternion.copy(h.quat);
      if (h.pointing && !grip) mesh.curl(0.9, 0.7, 0);
      else mesh.curl(grip ? 1 : 0.2 + trig * 0.3, grip ? 0.8 : 0.1);
      return;
    }
    this.gripPoint(h.held, mesh.position, h.side);
    if (h.held === 'yoke') {
      mesh.quaternion.setFromAxisAngle(_s.set(0, 0, 1), -this.yokeRoll * YOKE.rollMax).multiply(HORN_POSE);
      mesh.quaternion.slerp(h.quat, 0.15);
      mesh.curl(1, 0.9);
    } else {
      mesh.quaternion.copy(h.quat);
      mesh.curl(0.8, 0.7);
    }
  }

  private useMenu(h: HandState, click: boolean) {
    const m = this.o.menu;
    h.onMenu = false;
    if (!m.open || h.held) return;
    let r = m.finger(h.side, h.tip);
    if (!r.over) r = m.ray(h.side, h.rayO, h.rayD, click);
    h.onMenu = r.over;
    if (r.tick) this.pulse(h, 0.15, 12);
    if (r.pressed) {
      this.pulse(h, 0.8, 40);
      this.o.onAction(r.pressed);
    }
  }

  /** Switches on the panel. Ignored with a closed fist, just after letting go of a control, or over the menu. */
  private pokeTest(h: HandState, targets: PokeTarget[], grip: boolean) {
    h.pointing = h.onMenu;
    if (h.held || h.onMenu || grip || h.sinceHeld < 0.5) return;
    h.pointing ||= targets.some((t) => t.pos.distanceTo(h.tip) < t.r + 0.08);
    if (h.poke) {
      if (h.poke.pos.distanceTo(h.tip) > h.poke.r * 1.5) h.poke = null;
      return;
    }
    let best: PokeTarget | null = null,
      bd = Infinity;
    for (const t of targets) {
      const d = t.pos.distanceTo(h.tip);
      if (d < t.r && d / t.r < bd) {
        bd = d / t.r;
        best = t;
      }
    }
    if (best) {
      h.poke = best;
      best.hot = 0.25;
      this.pulse(h, 0.5, 30);
      this.o.onAction(best.id);
    }
  }
}
