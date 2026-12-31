// Pop-up flight guide. It turns to the page for the current phase of flight by itself and ticks items off as they are done.
import type * as THREE from 'three';
import type { Airliner } from '../sim/a320';
import type { Jet } from '../sim/f22';
import type { Flight } from '../sim/flight';
import { RWY } from '../sim/places';
import type { Kind } from './menu';
import { Panel } from './panel';

type Phase = 'before' | 'takeoff' | 'climb' | 'cruise' | 'approach' | 'landing' | 'after';
/** what to do, target, key, VR control, done? (undefined = information only) */
type Row = [what: string, target: string, key: string, vr: string, ok?: (f: Flight) => boolean];
interface Page {
  title: string;
  phase?: Phase;
  rows: Row[];
  /** speed to aim for on this page, kt */
  speed?: [number, number];
  note?: string;
}
const T = (f: Flight) => f.tel;
const bus = (f: Flight) => f as Airliner;
const between = (v: number, a: number, b: number) => v >= a && v <= b;

const C172: Page[] = [
  {
    title: 'BEFORE TAKEOFF',
    phase: 'before',
    rows: [
      ['Engine running', 'ON', 'I', 'Panel: START', (f) => f.running],
      ['Mixture (red)', 'RICH, pushed in', "'", 'Push red knob', (f) => f.ctl.mix > 0.85],
      ['Flaps', '10°', 'F', 'White lever down', (f) => f.ctl.flaps === 1],
      ['Trim', 'Near zero', '[ ]', 'Trim wheel', (f) => Math.abs(f.ctl.trim) < 0.15],
      ['Parking brake', 'OFF', 'P', 'A button', (f) => !f.ctl.park],
    ],
    note: 'Then full throttle.',
  },
  {
    title: 'TAKEOFF',
    phase: 'takeoff',
    speed: [55, 75],
    rows: [
      ['Throttle', 'FULL', 'W', 'Push black knob', (f) => f.ctl.thr > 0.95],
      ['Stay on the centre line', 'Rudder', 'A D', 'Left stick'],
      ['At 55 kt pull gently', 'Nose up 7-10°', 'Arrow down', 'Pull yoke', (f) => T(f).pitch > 5],
      ['Climb speed', '74 kt', '', '', (f) => T(f).ias > 68],
    ],
  },
  {
    title: 'CLIMB',
    phase: 'climb',
    speed: [70, 85],
    rows: [
      ['Speed', '74-80 kt', '', '', (f) => between(T(f).ias, 70, 85)],
      ['Nose', '7-10° up', '', '', (f) => between(T(f).pitch, 4, 12)],
      ['Flaps', 'UP above 200 ft', 'V', 'Lever up', (f) => f.ctl.flaps === 0],
      ['Trim', 'Until it holds itself', '[ ]', 'Right stick'],
    ],
    note: 'Too slow? Lower the nose. Stall is at 48-53 kt.',
  },
  {
    title: 'CRUISE',
    phase: 'cruise',
    speed: [95, 120],
    rows: [
      ['Power', '65-75 %', 'W S', 'Throttle', (f) => between(T(f).power, 0.55, 0.85)],
      ['Speed', '100-115 kt', '', '', (f) => between(T(f).ias, 95, 122)],
      ['Nose', '0-3°', '', '', (f) => between(T(f).pitch, -2, 4)],
      ['Angle of attack', '1-3°', '', ''],
      ['Flaps', 'UP', 'V', 'Lever up', (f) => f.ctl.flaps === 0],
    ],
    note: 'To descend: less power, not a steep nose.',
  },
  {
    title: 'APPROACH',
    phase: 'approach',
    speed: [62, 82],
    rows: [
      ['Flaps 10°', 'below 110 kt', 'F', 'Lever down', (f) => f.ctl.flaps >= 1],
      ['Flaps 20°', 'below 85 kt', 'F', 'Lever down', (f) => f.ctl.flaps >= 2],
      ['Speed', '65-75 kt', '', '', (f) => between(T(f).ias, 62, 78)],
      ['Descent', '350-500 ft/min', '', '', (f) => between(T(f).vsFpm, -650, -200)],
      ['Needles centred', 'Fly to the needle', '', '', (f) => Math.abs(T(f).loc) < 0.4 && Math.abs(T(f).gs_dev) < 0.6],
      ['Runway lights', '2 white, 2 red', '', ''],
    ],
    note: 'Height: 300 ft for each mile to go.',
  },
  {
    title: 'LANDING',
    phase: 'landing',
    speed: [58, 70],
    rows: [
      ['Flaps', '30°', 'F', 'Lever down', (f) => f.ctl.flaps === 3],
      ['Speed', '61-65 kt', '', '', (f) => between(T(f).ias, 57, 69)],
      ['Over the runway', 'Throttle IDLE', 'S', 'Pull knob', (f) => f.ctl.thr < 0.05],
      ['Just above it', 'Raise nose slowly', 'Arrow down', 'Pull yoke'],
      ['On the ground', 'Brakes', 'B', 'Triggers'],
    ],
    note: 'Not right? Full throttle, climb, flaps up in steps.',
  },
  {
    title: 'LIMITS',
    rows: [
      ['Stall, flaps up / 30°', '53 / 48 kt', '', ''],
      ['Flaps 10°', '110 kt max', '', ''],
      ['Flaps 20-30°', '85 kt max', '', ''],
      ['Normal cruise', '129 kt max', '', ''],
      ['Never exceed', '163 kt', '', ''],
      ['Stall angle of attack', 'about 16°', '', ''],
    ],
  },
];

const F22: Page[] = [
  {
    title: 'BEFORE TAKEOFF',
    phase: 'before',
    rows: [
      ['Engines', 'RUNNING', 'I', 'Panel: START', (f) => f.running],
      ['Flaps', 'Automatic', '', ''],
      ['Parking brake', 'OFF', 'P', 'A button', (f) => !f.ctl.park],
    ],
    note: 'Then full power and afterburner.',
  },
  {
    title: 'TAKEOFF',
    phase: 'takeoff',
    speed: [135, 200],
    rows: [
      ['Power', 'Up to the step', 'W', 'Thumbstick up', (f) => f.ctl.thr >= 0.79],
      ['Afterburner', 'Let go, push again', 'W', 'Thumbstick up', (f) => T(f).ab > 0.3],
      ['At 135 kt pull', 'Nose up 10°', 'Arrow down', 'Wrist back', (f) => T(f).pitch > 6],
      ['Gear', 'UP', 'G', 'A button', (f) => !f.ctl.gearDown],
    ],
  },
  {
    title: 'CLIMB AND CRUISE',
    phase: 'climb',
    speed: [300, 450],
    rows: [
      ['Climb speed', '350 kt', '', '', (f) => between(T(f).ias, 300, 450)],
      ['Climb angle', '20-60°', '', '', (f) => T(f).pitch > 15],
      ['Afterburner', 'OFF to save fuel', 'S', 'Thumbstick down', (f) => T(f).ab < 0.05],
      ['Supercruise', 'M 1.5+ above 30,000 ft', '', ''],
    ],
  },
  {
    title: 'MANOEUVRES',
    phase: 'cruise',
    speed: [300, 450],
    rows: [
      ['Roll', 'Stick to one side', '← →', 'Tilt wrist'],
      ['Loop', '350 kt, pull steadily', 'Arrow down', 'Wrist back'],
      ['Tight turn', 'Bank 80°, pull 6-9 g', '', ''],
      ['Cobra', '200 kt, full back 2 s', 'Shift + down', 'Full back'],
      ['Best turning speed', '350-420 kt', '', '', (f) => between(T(f).ias, 340, 430)],
      ['Normal angle of attack', 'up to 24°', '', '', (f) => T(f).alpha < 25],
    ],
    note: 'Pull too long and you run out of speed.',
  },
  {
    title: 'APPROACH',
    phase: 'approach',
    speed: [138, 180],
    rows: [
      ['Gear', 'DOWN below 250 kt', 'G', 'A button', (f) => f.ctl.gearDown],
      ['Speed', '145 kt', '', '', (f) => between(T(f).ias, 136, 165)],
      ['Angle of attack', 'about 11°', '', '', (f) => between(T(f).alpha, 7, 13)],
      ['Descent', '700-800 ft/min', '', '', (f) => between(T(f).vsFpm, -1000, -400)],
      ['Round marker in HUD', 'On the runway start', '', ''],
    ],
  },
  {
    title: 'LANDING',
    phase: 'landing',
    speed: [130, 155],
    rows: [
      ['Gear', 'DOWN', 'G', 'A button', (f) => T(f).gear > 0.98],
      ['Over the runway', 'Power IDLE', 'S', 'Thumbstick down', (f) => f.ctl.thr < 0.05],
      ['Hold the nose', '10° up, let it settle', '', '', (f) => between(T(f).pitch, 5, 13)],
      ['On the ground', 'Brakes', 'B', 'Triggers'],
    ],
  },
  {
    title: 'LIMITS',
    rows: [
      ['Load', '+9 / -3 g', '', '', (f) => between(T(f).g, -3.2, 9.3)],
      ['Angle of attack, normal', '24°', '', ''],
      ['Angle of attack, maximum', '60° below 250 kt', '', ''],
      ['Top speed, high / low', 'M 2.0 / M 1.2', '', ''],
      ['Fuel', 'Land below 1000 kg', '', '', (f) => (f as Jet).fuel > 1000],
      ['Hardest touchdown', '1,200 ft/min', '', ''],
    ],
  },
];

const A320: Page[] = [
  {
    title: 'BEFORE TAKEOFF',
    phase: 'before',
    rows: [
      ['Both engines', 'RUNNING', 'I', 'Panel: START', (f) => bus(f).sys.eng.every((e) => e.run)],
      ['Flaps', '1 or 2', 'F', 'Flap lever', (f) => between(f.ctl.flaps, 1, 3)],
      ['Autobrake', 'MAX', 'click', 'Point + trigger', (f) => bus(f).sys.sw.autobrk === 3],
      ['Ground spoilers', 'ARMED', 'click', 'Point + trigger', (f) => !!bus(f).sys.sw.spoilArm],
      ['Speed brake lever', 'IN', 'K', 'Lever', (f) => f.ctl.spoiler < 0.05],
      ['Parking brake', 'OFF', 'P', 'A button', (f) => !f.ctl.park],
    ],
    note: 'Then thrust to TO/GA.',
  },
  {
    title: 'TAKEOFF',
    phase: 'takeoff',
    speed: [140, 170],
    rows: [
      ['Thrust', 'TO/GA, 100 %', 'W, 3 pushes', 'Stick up, 3 pushes', (f) => f.ctl.thr > 0.98],
      ['At 140 kt pull gently', 'Nose up', 'Arrow down', 'Wrist back', (f) => T(f).pitch > 6],
      ['Hold', '15° nose up', '', '', (f) => between(T(f).pitch, 11, 19)],
      ['Climbing: gear', 'UP', 'G', 'A button', (f) => !f.ctl.gearDown],
    ],
  },
  {
    title: 'CLIMB',
    phase: 'climb',
    speed: [180, 300],
    rows: [
      ['Above 1,000 ft: thrust', 'Back to CL', 'S', 'Stick down', (f) => between(f.ctl.thr, 0.6, 0.7)],
      ['Above 160 kt', 'Flaps 1', 'V', 'Flap lever', (f) => f.ctl.flaps <= 1],
      ['Above 200 kt', 'Flaps 0', 'V', 'Flap lever', (f) => f.ctl.flaps === 0],
      ['Autothrust', 'ON', 'J', 'A/THR button', (f) => bus(f).ap.athr],
      ['Autopilot', 'ON', 'N', 'AP button', (f) => bus(f).ap.on],
      ['Speed to 10,000 ft', '250 kt', '', '', (f) => T(f).ias < 262],
    ],
    note: 'Set heading, altitude and speed with the knobs.',
  },
  {
    title: 'CRUISE',
    phase: 'cruise',
    speed: [220, 330],
    rows: [
      ['Speed', '250-300 kt, max M .80', '', '', (f) => T(f).ias < 335 && T(f).mach < 0.81],
      ['Nose', '2-3° up', '', '', (f) => between(T(f).pitch, -1, 6)],
      ['Angle of attack', '2-4°', '', '', (f) => between(T(f).alpha, 0, 6)],
      ['Autopilot', 'ON', 'N', 'AP button', (f) => bus(f).ap.on],
      ['Start down', '3 miles per 1,000 ft', '', ''],
    ],
  },
  {
    title: 'APPROACH',
    phase: 'approach',
    speed: [132, 210],
    rows: [
      ['10 miles: flaps 1', 'below 215 kt', 'F', 'Flap lever', (f) => f.ctl.flaps >= 1],
      ['7 miles: flaps 2', 'below 200 kt', 'F', 'Flap lever', (f) => f.ctl.flaps >= 2],
      ['Gear', 'DOWN', 'G', 'A button', (f) => f.ctl.gearDown],
      ['6 miles: flaps 3', 'below 185 kt', 'F', 'Flap lever', (f) => f.ctl.flaps >= 3],
      ['5 miles: flaps FULL', 'below 177 kt', 'F', 'Flap lever', (f) => f.ctl.flaps >= 4],
      ['Final speed', '137-145 kt', '', '', (f) => between(T(f).ias, 132, 150)],
      ['Purple diamonds', 'In the centre', '', '', (f) => Math.abs(T(f).loc) < 0.35 && Math.abs(T(f).gs_dev) < 0.5],
      ['Descent', '700-750 ft/min', '', '', (f) => between(T(f).vsFpm, -950, -500)],
    ],
    note: 'Too fast? Level off, speed brake (K), gear down early.',
  },
  {
    title: 'LANDING',
    phase: 'landing',
    speed: [128, 148],
    rows: [
      ['Gear and flaps', 'DOWN, FULL', '', '', (f) => T(f).gear > 0.98 && f.ctl.flaps === 4],
      ['Speed', 'about 140 kt', '', '', (f) => between(T(f).ias, 126, 148)],
      ['Nose', '2-4° up', '', '', (f) => between(T(f).pitch, 0, 7)],
      ['At 30 ft', 'Raise nose 2-3°', 'Arrow down', 'Wrist back'],
      ['At 20 ft', 'Thrust IDLE', 'S', 'Stick down', (f) => f.ctl.thr < 0.03],
      ['On the ground', 'Reverse', 'S again', 'Down again', (f) => f.ctl.rev > 0.3],
    ],
    note: 'Go around: TO/GA, 15° up, flaps one step up, gear up.',
  },
  {
    title: 'AUTOPILOT LANDING',
    rows: [
      ['1  Speed knob', '140 at 5 miles', 'wheel', 'Point + thumbstick', (f) => between(bus(f).ap.spd, 132, 150)],
      ['2  Autothrust', 'ON', 'J', 'A/THR button', (f) => bus(f).ap.athr],
      ['3  Approach', 'ON', 'H', 'APPR button', (f) => bus(f).ap.appr],
      ['4  Autopilot', 'ON', 'N', 'AP button', (f) => bus(f).ap.on],
      ['5  Gear, flaps', 'DOWN, FULL', 'G F', 'A, lever', (f) => f.ctl.gearDown && f.ctl.flaps === 4],
      ['Screen shows', 'LOC and G/S', '', '', (f) => bus(f).ap.lat === 'LOC' && bus(f).ap.ver === 'GS'],
    ],
    note: 'It lands and brakes by itself. Move the stick to take over.',
  },
  {
    title: 'LIMITS',
    rows: [
      ['Maximum speed', '350 kt / M .82', '', '', (f) => T(f).ias < 352],
      ['Flaps 1 / 2 / 3 / FULL', '215 200 185 177 kt', '', ''],
      ['Slowest now', 'amber line on screen', '', '', (f) => f.onGround || T(f).ias > bus(f).vls - 2],
      ['Angle of attack, clean', '13° max', '', ''],
      ['Angle of attack, flaps', '14-15° max', '', ''],
      ['Bank / nose up / g', '67° / 30° / 2.5', '', ''],
      ['Runway needed', 'about 1,500 m', '', '', () => RWY.len > 1500],
    ],
    note: 'The computers stop you from passing these.',
  },
];
const PAGES: Record<Kind, Page[]> = { c172: C172, f22: F22, a320: A320 };

const W = 780,
  H = 960,
  FOOT = 96;

export class Guide extends Panel {
  private kind: Kind = 'c172';
  private page = 0;
  private auto = true;
  private phase: Phase = 'before';
  constructor() {
    super(W, H, 0.27);
  }
  place(parent: THREE.Object3D, eye: THREE.Vector3, kind: Kind, swapped: boolean) {
    this.kind = kind;
    this.page = 0;
    this.auto = true;
    // on the side opposite the menu
    const s = kind === 'c172' && swapped ? 1 : -1;
    this.root.scale.setScalar(kind === 'c172' ? 0.8 : 1);
    this.put(
      parent,
      eye,
      s * (kind === 'c172' ? 0.17 : 0.29),
      kind === 'c172' ? -0.05 : -0.08,
      kind === 'c172' ? -0.34 : -0.45,
    );
  }
  protected hit(u: number, v: number) {
    return v < H - FOOT ? -1 : Math.floor(u / (W / 4));
  }
  protected idOf(i: number) {
    return ['g:prev', 'g:next', 'g:auto', 'guide'][i];
  }
  act(id: string) {
    const n = PAGES[this.kind].length;
    if (id === 'g:auto') this.auto = !this.auto;
    else {
      this.auto = false;
      this.page = (this.page + (id === 'g:next' ? 1 : n - 1)) % n;
    }
    this.acc = 1;
  }

  /** Where in the flight are we? Small steps back are ignored so the page does not flicker. */
  private where(f: Flight): Phase {
    const t = f.tel,
      p = this.phase,
      agl = t.agl * 3.281;
    if (f.onGround) {
      if (p === 'landing' || p === 'after') return t.gs > 3 ? 'landing' : 'before';
      return f.ctl.thr > 0.5 || t.gs > 25 ? 'takeoff' : 'before';
    }
    if (p === 'takeoff' && agl < 400) return 'takeoff';
    const inbound = t.ilsValid && t.dme < 11 && t.vsFpm < 300 && t.gsDeg < 6;
    if (inbound || (p === 'approach' && t.ilsValid && t.vsFpm < 900))
      return agl < 320 && t.dme < 2 ? 'landing' : 'approach';
    if (p === 'landing' && t.vsFpm < 200 && agl < 400) return 'landing';
    if (t.vsFpm > (p === 'climb' ? 250 : 600)) return 'climb';
    return p === 'climb' && t.vsFpm > 150 ? 'climb' : 'cruise';
  }

  update(f: Flight, xr: boolean, dt: number) {
    const now = this.where(f);
    if (now !== this.phase) {
      this.phase = now;
      this.acc = 1;
    }
    if (this.auto) {
      const list = PAGES[this.kind],
        i = list.findIndex((p) => p.phase === this.phase);
      // the F-22 has one page for climb and cruise speed, and shows manoeuvres in level flight
      if (i >= 0) this.page = i;
    }
    if (!this.open) return;
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) this.flash = -1;
    if ((this.acc += dt) < 0.25) return;
    this.acc = 0;
    const g = this.g,
      p = PAGES[this.kind][this.page],
      t = f.tel;
    const text = (
      s: string,
      x: number,
      y: number,
      px: number,
      col: string,
      al: CanvasTextAlign = 'left',
      max = 999,
      w = 600,
    ) => {
      g.font = `${w} ${px}px system-ui, "Helvetica Neue", Arial, sans-serif`;
      g.textAlign = al;
      g.textBaseline = 'middle';
      g.fillStyle = col;
      g.fillText(s, x, y, max);
    };
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(12,17,24,.95)';
    g.beginPath();
    g.roundRect(0, 0, W, H, 30);
    g.fill();
    text(p.title, 32, 50, 44, '#fff', 'left', 560, 700);
    text(
      this.auto ? 'AUTO PAGE' : `${this.page + 1} / ${PAGES[this.kind].length}`,
      W - 32,
      50,
      24,
      this.auto ? '#6fe39a' : '#9aabbd',
      'right',
    );
    // live numbers with the target speed for this phase
    const good = !p.speed || f.onGround || between(t.ias, p.speed[0], p.speed[1]);
    g.fillStyle = '#18222f';
    g.beginPath();
    g.roundRect(24, 88, W - 48, 104, 16);
    g.fill();
    const live: [string, string, string][] = [
      [p.speed ? `SPEED (${p.speed[0]}-${p.speed[1]})` : 'SPEED kt', t.ias.toFixed(0), good ? '#fff' : '#ffb347'],
      ['HEIGHT ft', Math.max(0, t.agl * 3.281).toFixed(0), '#fff'],
      ['CLIMB ft/min', String(Math.round(t.vsFpm / 50) * 50 || 0), '#fff'],
      ['NOSE / AOA', `${t.pitch.toFixed(0)}° / ${t.alpha.toFixed(0)}°`, '#fff'],
    ];
    live.forEach(([a, b, c], i) => {
      const x = 24 + ((W - 48) / 4) * (i + 0.5);
      text(a, x, 114, 20, '#93a5b8', 'center', 170);
      text(b, x, 158, 42, c, 'center', 170);
    });
    let y = 236;
    for (const [what, target, key, vr, ok] of p.rows) {
      const done = ok?.(f);
      if (ok) {
        g.strokeStyle = done ? '#4fdc86' : '#5c6b7b';
        g.lineWidth = 4;
        g.beginPath();
        g.roundRect(32, y - 17, 34, 34, 8);
        g.stroke();
        if (done) {
          g.strokeStyle = '#4fdc86';
          g.lineWidth = 6;
          g.beginPath();
          g.moveTo(40, y);
          g.lineTo(47, y + 8);
          g.lineTo(59, y - 9);
          g.stroke();
        }
      } else {
        g.fillStyle = '#5c6b7b';
        g.beginPath();
        g.arc(49, y, 5, 0, 7);
        g.fill();
      }
      const how = xr ? vr : key;
      text(what, 84, y, 30, done ? '#a9c7b5' : '#fff', 'left', 290);
      text(target, 390, y, 29, done ? '#4fdc86' : '#ffd479', 'left', how ? 200 : 350);
      if (how) {
        g.fillStyle = '#22344c';
        g.beginPath();
        g.roundRect(W - 176, y - 22, 152, 44, 9);
        g.fill();
        text(how, W - 100, y, 26, '#cfe0ff', 'center', 138);
      }
      y += 66;
    }
    if (p.note) text(p.note, 32, H - FOOT - 34, 27, '#c5d2df', 'left', W - 64, 500);
    ['‹ BACK', 'NEXT ›', this.auto ? 'AUTO ✓' : 'AUTO', 'CLOSE'].forEach((b, i) => {
      const x = (W / 4) * i,
        hot = Object.values(this.hover).includes(i);
      g.fillStyle = this.flash === i ? '#7db0ff' : i === 2 && this.auto ? '#23603f' : hot ? '#38557c' : '#1d2b3d';
      g.beginPath();
      g.roundRect(x + 10, H - FOOT + 6, W / 4 - 20, FOOT - 22, 16);
      g.fill();
      text(b, x + W / 8, H - FOOT / 2 - 4, 30, '#fff', 'center');
    });
    this.tex.needsUpdate = true;
  }
}
