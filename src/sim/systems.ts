// A320 systems behind the overhead panel, simplified but consistent: electrics, APU, fuel, hydraulics, bleed air and
// the engine start sequence. Every switch the pilot can move has a state here; cockpit lights are derived from it.
export type SwitchId =
  | 'bat1'
  | 'bat2'
  | 'ext'
  | 'gen1'
  | 'gen2'
  | 'apugen'
  | 'bustie'
  | 'galley'
  | 'apumaster'
  | 'apustart'
  | 'apubleed'
  | 'pumpL1'
  | 'pumpL2'
  | 'pumpC1'
  | 'pumpC2'
  | 'pumpR1'
  | 'pumpR2'
  | 'xfeed'
  | 'hydG'
  | 'hydB'
  | 'hydY'
  | 'hydYe'
  | 'ptu'
  | 'pack1'
  | 'pack2'
  | 'bleed1'
  | 'bleed2'
  | 'hotair'
  | 'ramair'
  | 'aiWing'
  | 'aiEng1'
  | 'aiEng2'
  | 'probe'
  | 'ditching'
  | 'ir1'
  | 'ir2'
  | 'ir3'
  | 'elac1'
  | 'sec1'
  | 'fac1'
  | 'elac2'
  | 'sec2'
  | 'sec3'
  | 'fac2'
  | 'strobe'
  | 'beacon'
  | 'wingLt'
  | 'nav'
  | 'rwyTurn'
  | 'landL'
  | 'landR'
  | 'nose'
  | 'dome'
  | 'belts'
  | 'smoke'
  | 'emer'
  | 'wiperL'
  | 'wiperR'
  | 'fire1'
  | 'fire2'
  | 'fireApu'
  | 'eng1'
  | 'eng2'
  | 'mode'
  | 'park'
  | 'autobrk'
  | 'spoilArm';

/** Number of positions of every switch that is not a plain on/off. */
export const POSITIONS: Partial<Record<SwitchId, number>> = {
  strobe: 3, // off, auto, on
  nose: 3, // off, taxi, take-off
  dome: 3, // off, dim, bright
  wiperL: 3,
  wiperR: 3,
  autobrk: 4, // off, low, medium, max
};

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const READY: SwitchId[] = [
  'bat1',
  'bat2',
  'gen1',
  'gen2',
  'apugen',
  'bustie',
  'galley',
  'pumpL1',
  'pumpL2',
  'pumpC1',
  'pumpC2',
  'pumpR1',
  'pumpR2',
  'hydG',
  'hydB',
  'hydY',
  'ptu',
  'pack1',
  'pack2',
  'bleed1',
  'bleed2',
  'hotair',
  'ir1',
  'ir2',
  'ir3',
  'elac1',
  'sec1',
  'fac1',
  'elac2',
  'sec2',
  'sec3',
  'fac2',
  'beacon',
  'nav',
  'belts',
  'smoke',
  'emer',
  'eng1',
  'eng2',
  'spoilArm',
];

export interface Engine {
  /** high-pressure and fan speed, % */
  n2: number;
  n1: number;
  egt: number;
  lit: boolean;
  /** running and able to give thrust */
  run: boolean;
}

export class Systems {
  sw = {} as Record<SwitchId, number>;
  eng: Engine[] = [];
  apu = 0; // % rpm
  /** electrical power: batteries only (dc) or generators / ground power (ac) */
  dc = false;
  ac = false;
  /** hydraulic pressure 0-1 */
  hyd = { g: 1, b: 1, y: 1 };
  bleed = false;
  align = 1; // inertial reference alignment 0-1
  /** changes whenever a light may have to be redrawn */
  rev = 0;

  constructor() {
    this.ready();
  }

  private blank() {
    const ids: SwitchId[] = [
      ...READY,
      'ext',
      'apumaster',
      'apustart',
      'apubleed',
      'xfeed',
      'hydYe',
      'ramair',
      'aiWing',
      'aiEng1',
      'aiEng2',
      'probe',
      'ditching',
      'strobe',
      'wingLt',
      'rwyTurn',
      'landL',
      'landR',
      'nose',
      'dome',
      'wiperL',
      'wiperR',
      'fire1',
      'fire2',
      'fireApu',
      'mode',
      'park',
      'autobrk',
    ];
    for (const i of ids) this.sw[i] = 0;
  }
  /** Everything set for take-off with both engines running. */
  ready() {
    this.blank();
    for (const i of READY) this.sw[i] = 1;
    this.sw.strobe = 1;
    this.sw.dome = 1;
    this.sw.landL = this.sw.landR = 1;
    this.sw.nose = 2;
    this.eng = [0, 1].map(() => ({ n2: 60, n1: 20, egt: 430, lit: true, run: true }));
    this.apu = 0;
    this.align = 1;
    this.hyd = { g: 1, b: 1, y: 1 };
    this.dc = this.ac = this.bleed = true;
    this.rev++;
  }
  /** Parked for the night: everything off, ground power plugged in. */
  coldAndDark() {
    this.blank();
    this.sw.park = 1;
    for (const i of [
      'gen1',
      'gen2',
      'apugen',
      'bustie',
      'galley',
      'hydG',
      'hydY',
      'ptu',
      'bleed1',
      'bleed2',
      'elac1',
      'sec1',
      'fac1',
      'elac2',
      'sec2',
      'sec3',
      'fac2',
      'hotair',
      'pack1',
      'pack2',
    ] as SwitchId[])
      this.sw[i] = 1; // these push buttons rest in the lights-out position
    this.eng = [0, 1].map(() => ({ n2: 0, n1: 0, egt: 20, lit: false, run: false }));
    this.apu = this.align = 0;
    this.hyd = { g: 0, b: 0, y: 0 };
    this.dc = this.ac = this.bleed = false;
    this.rev++;
  }

  press(id: SwitchId, onGround: boolean) {
    const s = this.sw,
      n = POSITIONS[id] ?? 2;
    if (id === 'ext' && !onGround) return;
    if (id === 'apustart' && (!s.apumaster || this.apu > 5)) return;
    s[id] = (s[id] + 1) % n;
    if (id === 'apumaster' && !s.apumaster) s.apustart = 0;
    if (id === 'fire1' && s.fire1) s.eng1 = 0;
    if (id === 'fire2' && s.fire2) s.eng2 = 0;
    if (id === 'fireApu' && s.fireApu) s.apumaster = s.apustart = 0;
    this.rev++;
  }

  /** Fuel reaches an engine through its own pumps, the other side with cross-feed, or by gravity when low. */
  fuelTo(i: number, altM: number) {
    const s = this.sw,
      own = i ? s.pumpR1 || s.pumpR2 : s.pumpL1 || s.pumpL2,
      other = i ? s.pumpL1 || s.pumpL2 : s.pumpR1 || s.pumpR2;
    return !!(this.ac && (own || s.pumpC1 || s.pumpC2 || (s.xfeed && other))) || altM < 4500;
  }

  step(h: number, altM: number, onGround: boolean, fuel: number, airflow: number) {
    const s = this.sw,
      was = [this.ac, this.dc, this.apu > 95, this.bleed, this.eng[0].run, this.eng[1].run, this.align >= 1].join();
    // APU: about 25 s to speed (shortened from about a minute)
    const apuOn = s.apumaster && s.apustart && this.dc && !s.fireApu && fuel > 0;
    this.apu = clamp(this.apu + (apuOn ? 4 : -7) * h, 0, 100);
    const apuUp = this.apu > 95;

    // electrics
    const g1 = this.eng[0].n2 > 50 && s.gen1,
      g2 = this.eng[1].n2 > 50 && s.gen2;
    this.ac = !!(g1 || g2 || (apuUp && s.apugen) || (s.ext && onGround));
    this.dc = this.ac || !!(s.bat1 || s.bat2);
    if (s.ext && !onGround) s.ext = 0;

    // pneumatics
    this.bleed = !!((apuUp && s.apubleed) || (this.eng[0].run && s.bleed1) || (this.eng[1].run && s.bleed2));

    // engines: starter needs bleed air, light-up needs fuel and the master switch
    this.eng.forEach((e, i) => {
      const master = i ? s.eng2 : s.eng1,
        fire = i ? s.fire2 : s.fire1,
        fed = master && !fire && fuel > 0 && this.fuelTo(i, altM);
      if (e.run && !fed) {
        e.run = e.lit = false;
        this.rev++;
      }
      if (e.run) return; // speed is set by the thrust model
      const cranking = fed && this.dc && (this.bleed || airflow > 110) && e.n2 < 58;
      if (cranking && e.n2 > 19) e.lit = true;
      const target = e.lit ? 60 : cranking ? 24 : airflow * 0.09;
      e.n2 += clamp(target - e.n2, -5 * h, (e.lit ? 4.2 : 3.4) * h);
      e.n1 += (Math.max(0, (e.n2 - 18) * 0.48) - e.n1) * Math.min(1, h);
      e.egt += ((e.lit ? 430 + 190 * Math.sin(clamp((e.n2 - 20) / 40, 0, 1) * Math.PI) : 25) - e.egt) * h * 0.8;
      if (e.lit && e.n2 > 57) {
        e.run = true;
        this.rev++;
      }
    });

    // hydraulics: engine pumps, electric pumps, and the transfer unit between green and yellow
    const to = (v: number, on: unknown) => clamp(v + (on ? 0.35 : -0.05) * h, 0, 1);
    const g = this.eng[0].n2 > 20 && s.hydG,
      y = (this.eng[1].n2 > 20 && s.hydY) || (s.hydYe && this.ac),
      hy = this.hyd;
    hy.b = to(hy.b, s.hydB && this.ac && (this.eng[0].run || this.eng[1].run || !onGround));
    hy.g = to(hy.g, g || (s.ptu && hy.y > 0.6 && y));
    hy.y = to(hy.y, y || (s.ptu && hy.g > 0.6 && g));

    this.align = s.ir1 || s.ir2 || s.ir3 ? (this.dc ? Math.min(1, this.align + h / 30) : 0) : 0;
    if (was !== [this.ac, this.dc, this.apu > 95, this.bleed, this.eng[0].run, this.eng[1].run, this.align >= 1].join())
      this.rev++;
  }

  /** Share of flight-control authority left (three circuits; any one flies the aircraft). */
  get controls() {
    const { g, b, y } = this.hyd;
    return clamp(Math.max(g, b, y) * 0.7 + (g + b + y) * 0.1, 0.12, 1);
  }

  /** Text and colour shown by a push button: upper and lower half. */
  light(id: SwitchId): [string, string][] {
    const s = this.sw,
      on = !!s[id],
      off: [string, string] = ['OFF', '#ffffff'],
      fault: [string, string] = ['FAULT', '#ffa020'];
    if (!this.dc) return [];
    switch (id) {
      case 'bat1':
      case 'bat2':
      case 'pack1':
      case 'pack2':
      case 'hotair':
      case 'ptu':
      case 'galley':
      case 'bustie':
      case 'elac1':
      case 'sec1':
      case 'fac1':
      case 'elac2':
      case 'sec2':
      case 'sec3':
      case 'fac2':
        return on ? [] : [off];
      case 'pumpL1':
      case 'pumpL2':
      case 'pumpC1':
      case 'pumpC2':
      case 'pumpR1':
      case 'pumpR2':
        return on ? (this.ac ? [] : [fault]) : [off];
      case 'gen1':
      case 'gen2':
        return on ? (this.eng[id === 'gen1' ? 0 : 1].n2 > 50 ? [] : [fault]) : [off];
      case 'apugen':
        return on ? [] : [off];
      case 'hydG':
      case 'hydY':
        return on ? (this.eng[id === 'hydG' ? 0 : 1].n2 > 20 ? [] : [fault]) : [off];
      case 'hydB':
        return on ? [] : [off];
      case 'bleed1':
      case 'bleed2':
        return on ? [] : [off];
      case 'ext':
        return on ? [['ON', '#4da3ff']] : this.eng[0].run || this.eng[1].run ? [] : [['AVAIL', '#40ff70']];
      case 'apustart':
        return this.apu > 95 ? [['AVAIL', '#40ff70']] : on ? [['ON', '#4da3ff']] : [];
      case 'xfeed':
        return on
          ? [
              ['ON', '#ffffff'],
              ['OPEN', '#40ff70'],
            ]
          : [];
      case 'ir1':
      case 'ir2':
      case 'ir3':
        return on && this.align < 1 ? [['ALIGN', '#ffffff']] : on ? [] : [off];
      case 'fire1':
      case 'fire2':
      case 'fireApu':
        return on
          ? [
              ['SQUIB', '#ffffff'],
              ['PUSHED', '#ff5040'],
            ]
          : [];
      default:
        return on ? [['ON', '#4da3ff']] : [];
    }
  }
}
