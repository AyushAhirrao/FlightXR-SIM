// Aircraft sound. Recorded engine and cabin loops are mixed from the live flight state, placed around the pilot's head,
// and filtered by where the listener is: inside the cabin or outside. Sources and licences: docs/CREDITS.md.
import * as THREE from 'three';
import type { Airliner } from '../sim/a320';
import type { CraftKind } from '../sim/alerts';
import type { Flight } from '../sim/flight';
import { RWY } from '../sim/places';
import { type Bank, loadBank } from './bank';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ramp = (x: number, a: number, b: number) => clamp((x - a) / (b - a));

type Place = 'engL' | 'engR' | 'front' | 'back' | 'air' | 'floor' | 'panel' | 'roof';
/** Direction of each source from the pilot, aircraft axes. */
const WHERE: Record<CraftKind, Record<Place, [number, number, number]>> = {
  c172: {
    engL: [0, -0.4, -1.6],
    engR: [0, -0.4, -1.6],
    front: [0, -0.2, -1.8],
    back: [0, 0, 2],
    air: [-0.8, 0.5, -0.5],
    floor: [0, -1.4, 0.2],
    panel: [0.3, -0.4, -0.7],
    roof: [0.2, 0.6, 0],
  },
  f22: {
    engL: [-0.7, -0.5, 6],
    engR: [0.7, -0.5, 6],
    front: [0, 0, -2],
    back: [0, -0.3, 8],
    air: [0, 0.6, -0.6],
    floor: [0, -1.5, 0.3],
    panel: [0, -0.4, -0.7],
    roof: [0, 0.4, 0.5],
  },
  a320: {
    engL: [-5, -2, 8],
    engR: [5.5, -2, 8],
    front: [0, 0, -2],
    back: [0, 0, 5],
    air: [0, 0.5, -1],
    floor: [0.3, -1.6, 1],
    panel: [0.5, -0.4, -0.7],
    roof: [0.5, 0.5, 0],
  },
};
const PLACES = Object.keys(WHERE.c172) as Place[];

interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
  filter: BiquadFilterNode;
  base: number;
}
export interface Hearing {
  flight: Flight;
  kind: CraftKind;
  /** seen from outside */
  outside: boolean;
  /** direction the head faces and its up, aircraft axes */
  look: THREE.Vector3;
  up: THREE.Vector3;
  dt: number;
  /** continuous warnings */
  stall: boolean;
  chime: boolean;
  /** between stand and runway */
  taxi: boolean;
}

export class Sound {
  private ctx: AudioContext = null;
  private bank: Bank = null;
  private loops = new Map<string, Loop>();
  private spots = {} as Record<Place, PannerNode>;
  private cabin: BiquadFilterNode;
  private world: GainNode;
  private voice: GainNode;
  private room: GainNode;
  private buzz: { osc: OscillatorNode; gain: GainNode }[] = [];
  private volume: GainNode;
  private kind: CraftKind = null;
  private speech: string[] = [];
  private busy = 0;
  private last = {
    gear: 1,
    flaps: 0,
    flapPos: 0,
    thr: 0,
    ab: 0,
    ground: true,
    spoiler: 0,
    park: false,
    lit: 0,
    ptu: 0,
  };
  private roll = 0;
  private clock = 0;
  private quiet = 0;
  private told = new Set<string>();
  private starting = false;
  muted = false;

  start() {
    if (this.ctx) return void this.ctx.resume();
    const AC =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    // everything passes a gentle limiter, so afterburner and warnings together never distort
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.knee.value = 12;
    limit.ratio.value = 5;
    limit.attack.value = 0.004;
    limit.release.value = 0.22;
    this.volume = ctx.createGain();
    this.volume.gain.value = 0;
    this.volume.connect(limit).connect(ctx.destination);
    this.world = ctx.createGain(); // ducked under speech
    this.world.connect(this.volume);
    this.cabin = ctx.createBiquadFilter();
    this.cabin.type = 'lowpass';
    this.cabin.Q.value = 0.3;
    this.cabin.connect(this.world);
    this.voice = ctx.createGain();
    this.voice.connect(this.volume);
    // short reflections of a small hard room
    const n = Math.round(ctx.sampleRate * 0.16),
      ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (const c of [0, 1]) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.17));
    }
    const echo = ctx.createConvolver();
    echo.buffer = ir;
    this.room = ctx.createGain();
    this.room.gain.value = 0.16;
    this.room.connect(echo).connect(this.volume);
    for (const p of PLACES) {
      const s = (this.spots[p] = ctx.createPanner());
      s.panningModel = p === 'engL' || p === 'engR' || p === 'panel' || p === 'roof' ? 'HRTF' : 'equalpower';
      s.rolloffFactor = 0;
      s.connect(p === 'panel' || p === 'roof' ? this.world : this.cabin);
    }
    loadBank(ctx)
      .then((b) => {
        this.bank = b;
        this.wire();
      })
      .catch((e) => console.warn('Sound not loaded:', e));
  }

  private wire() {
    const ctx = this.ctx;
    const add = (id: string, name: string, at: Place) => {
      const s = this.bank.get(name),
        src = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        gain = ctx.createGain();
      src.buffer = s.buf;
      src.loop = true;
      filter.type = 'lowpass';
      filter.frequency.value = 12000;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.spots[at]);
      src.start(0, Math.random() * s.buf.duration);
      this.loops.set(id, { src, gain, filter, base: s.base });
    };
    for (const p of ['pistonIdle', 'pistonFast', 'pistonLow', 'pistonMid', 'pistonHigh', 'pistonOut'])
      add(p, p, 'front');
    for (const s of ['L', 'R'] as const) {
      const at = `eng${s}` as Place;
      add('fanIdle' + s, 'fanIdle', at);
      add('thrust' + s, 'thrust', at);
      add('jetIdle' + s, 'jetIdle', at);
      add('jetPower' + s, 'jetPower', at);
      // fan tones: many weak harmonics of the shaft speed, the "buzz saw" of a turbofan at high power
      const re = new Float32Array(48),
        im = new Float32Array(48);
      for (let i = 1; i < 48; i++) im[i] = ((0.3 + 0.7 * Math.random()) / Math.pow(i, 0.55)) * (i === 36 ? 3 : 1);
      const osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.setPeriodicWave(ctx.createPeriodicWave(re, im));
      gain.gain.value = 0;
      osc.connect(gain).connect(this.spots[at]);
      osc.start();
      this.buzz.push({ osc, gain });
    }
    add('burner', 'burner', 'back');
    add('flyover', 'flyover', 'back');
    add('fans', 'fans', 'panel');
    add('cabinAir', 'cabinAir', 'air');
    add('wind', 'wind', 'air');
    add('gearAir', 'gearAir', 'floor');
    add('rollout', 'rollout', 'floor');
    add('buffet', 'buffet', 'floor');
    add('motor', 'motor', 'floor');
    add('gearMotor', 'motor', 'floor');
    add('reed', 'reed', 'air');
    add('cricket', 'cricket', 'roof');
  }

  /** One short sound. `rate` also changes its pitch. */
  play(name: string, at: Place = 'panel', gain = 0.5, rate = 1) {
    const s = this.bank?.get(name);
    if (!s || this.muted) return 0;
    const src = this.ctx.createBufferSource(),
      g = this.ctx.createGain();
    src.buffer = s.buf;
    src.playbackRate.value = rate;
    g.gain.value = gain;
    src.connect(g).connect(this.spots[at]);
    if (at === 'panel' || at === 'roof') g.connect(this.room);
    src.start();
    return s.buf.duration / rate;
  }
  /** Spoken lines wait for each other; urgent ones go first and drop older chatter. */
  say(names: string[]) {
    const urgent = names.some((n) => n === 'whoop' || n === 'v.pullup' || n === 'v.stall');
    if (urgent) this.speech.length = 0;
    // height calls are only useful at that moment
    else if (names.length) this.speech = this.speech.filter((n) => !/^v\.\d/.test(n));
    this.speech.push(...names);
  }
  private talk() {
    const now = this.ctx.currentTime;
    if (now < this.busy) return;
    const n = this.speech.shift();
    if (!n) return;
    const s = this.bank.get(n);
    if (!s) return;
    const src = this.ctx.createBufferSource(),
      g = this.ctx.createGain();
    src.buffer = s.buf;
    g.gain.value = n.startsWith('r.') ? 0.62 : n.startsWith('v.') ? 0.95 : 0.5;
    src.connect(g).connect(this.voice);
    g.connect(this.room);
    src.start();
    this.busy = now + s.buf.duration * (/^v\.\d/.test(n) ? 0.92 : 1) + 0.03;
    // the engines step back a little while somebody speaks
    this.world.gain.setTargetAtTime(0.62, now, 0.05);
    this.world.gain.setTargetAtTime(1, this.busy, 0.25);
  }
  /** Line up: the tower says the runway is free. */
  cleared(kind: CraftKind) {
    if (this.told.has('go')) return;
    this.told.add('go');
    this.radio(kind, 'go');
  }
  private radio(kind: CraftKind, what: 'go' | 'land') {
    this.say(['static', `r.${kind}`, `r.${RWY.airport}.${what}`, 'static']);
  }

  /** A new flight: forget what was said. */
  reset(ground: boolean) {
    this.speech.length = 0;
    this.told.clear();
    this.quiet = this.clock = 0;
    this.last.ground = ground;
    this.kind = null;
  }

  /** A switch or button was pressed. */
  click(id: string) {
    const r = 0.94 + Math.random() * 0.12;
    if (id.startsWith('sw:eng') || id === 'sw:park' || id === 'park') this.play('detent', 'panel', 0.6, r);
    else if (/^sw:(strobe|beacon|wingLt|nav|rwyTurn|land|nose|dome|belts|smoke|emer)/.test(id) || id === 'lights')
      this.play('switch', 'roof', 0.5, r);
    else if (id.startsWith('sw:')) this.play('button', 'roof', 0.5, r);
    else if (id.startsWith('turn:')) this.play('tick', 'panel', 0.3, r);
    else this.play('button', 'panel', 0.45, r);
    if (id === 'sw:belts' || id === 'sw:smoke') this.play('dingdong', 'roof', 0.4);
  }

  touchdown(vs: number, paved: boolean) {
    const k = clamp(vs / 3.2, 0.15, 1);
    this.play('thump', 'floor', 0.5 + 1.1 * k, 1.1 - 0.35 * k);
    if (!paved) return;
    this.play('chirp', 'floor', 0.35 + 0.4 * k, 0.9 + Math.random() * 0.25);
    this.play('chirp', 'floor', 0.25 + 0.3 * k, 1.1 + Math.random() * 0.2);
  }
  crash() {
    this.speech.length = 0;
    this.play('crash', 'front', 1.3);
  }

  update(h: Hearing) {
    if (!this.bank) return;
    this.clock += h.dt;
    const ctx = this.ctx,
      now = ctx.currentTime,
      f = h.flight,
      t = f.tel,
      out = h.outside,
      c = f.ctl,
      liner = h.kind === 'a320' ? (f as Airliner) : null,
      L = this.last;
    const to = (p: AudioParam, v: number, k = 0.07) => p.setTargetAtTime(Number.isFinite(v) ? v : 0, now, k);
    const set = (id: string, gain: number, rate = 1, cut = 12000) => {
      const l = this.loops.get(id);
      to(l.gain.gain, gain);
      if (gain > 0.001) {
        to(l.src.playbackRate, clamp(rate, 0.25, 3));
        to(l.filter.frequency, cut);
      }
    };
    if (this.kind !== h.kind) {
      this.kind = h.kind;
      for (const p of PLACES) {
        const [x, y, z] = WHERE[h.kind][p],
          s = this.spots[p];
        s.positionX.value = x;
        s.positionY.value = y;
        s.positionZ.value = z;
      }
      Object.assign(L, { gear: t.gear, flaps: c.flaps, flapPos: liner?.conf ?? t.flapDeg / 10, thr: c.thr, ab: t.ab });
      Object.assign(L, { spoiler: c.spoiler ?? 0, park: c.park, lit: f.running ? 2 : 0 });
    }
    const ear = ctx.listener;
    if (ear.forwardX) {
      to(ear.forwardX, h.look.x, 0.02);
      to(ear.forwardY, h.look.y, 0.02);
      to(ear.forwardZ, h.look.z, 0.02);
      to(ear.upX, h.up.x, 0.02);
      to(ear.upY, h.up.y, 0.02);
      to(ear.upZ, h.up.z, 0.02);
    } else ear.setOrientation(h.look.x, h.look.y, h.look.z, h.up.x, h.up.y, h.up.z);
    to(this.volume.gain, this.muted ? 0 : 0.85, 0.15);
    // walls keep the high tones out
    to(this.cabin.frequency, out ? 15000 : h.kind === 'c172' ? 6500 : h.kind === 'f22' ? 3200 : 4800, 0.12);

    const dead = f.crashed,
      q = Math.pow(t.ias / (h.kind === 'c172' ? 125 : h.kind === 'f22' ? 480 : 300), 2),
      rough = clamp(Math.abs(t.g - 1) * 0.35),
      on = (k: CraftKind) => (h.kind === k && !dead ? 1 : 0);

    // ---------- piston engine: neighbouring recordings are blended by RPM ----------
    {
      const k = on('c172'),
        rpm = t.rpm,
        load = f.running ? 0.35 + 0.65 * clamp(t.power) : 0.22,
        N = ['pistonIdle', 'pistonFast', 'pistonLow', 'pistonMid', 'pistonHigh'];
      const near = N.map((n) => this.loops.get(n).base);
      N.forEach((n, i) => {
        const lo = i ? near[i - 1] : 0,
          hi = near[i + 1] ?? 9999,
          w = rpm <= near[i] ? (i ? ramp(rpm, lo, near[i]) : 1) : 1 - ramp(rpm, near[i], hi);
        const turning = ramp(rpm, 120, 420),
          // leaned too far, the engine starts to miss
          miss = f.running && c.mix < 0.32 ? 0.65 + 0.35 * Math.sin(now * 31) * Math.sin(now * 13) : 1;
        set(n, k * Math.sqrt(w) * turning * load * miss * (out ? 0.25 : 1), rpm / near[i], 700 + 6500 * load);
      });
      set('pistonOut', out ? k * ramp(rpm, 200, 900) * (0.25 + 0.75 * clamp(t.power)) * 1.1 : 0, rpm / 1910);
    }

    // ---------- turbofans of the airliner ----------
    for (const [i, s] of (['L', 'R'] as const).entries()) {
      const e = liner?.sys.eng[i],
        k = on('a320'),
        n1 = (e?.n1 ?? 0) / 100,
        n2 = (e?.n2 ?? 0) / 100;
      set(
        'fanIdle' + s,
        k * ramp(n2, 0.06, 0.55) * (out ? 0.8 : 0.34) * (1 - 0.5 * ramp(n1, 0.4, 0.9)),
        0.45 + 0.55 * (n2 / 0.6) + i * 0.006,
        1800 + 7000 * n2,
      );
      set(
        'thrust' + s,
        k * Math.pow(clamp(n1), 1.7) * (out ? 0.6 : 0.62),
        0.68 + 0.38 * n1 + i * 0.005,
        500 + 3200 * n1,
      );
      const b = this.buzz[i];
      to(b.osc.frequency, Math.max(5, n1 * 83.4 * (1 + i * 0.004)));
      to(b.gain.gain, k * (0.004 * ramp(n1, 0.05, 0.3) + 0.03 * ramp(n1, 0.72, 0.95)) * (out ? 2 : 1));
      // ---------- fighter ----------
      const j = on('f22'),
        p = clamp(t.rpm / 100),
        v = clamp(t.power);
      set(
        'jetIdle' + s,
        j * ramp(p, 0.08, 0.6) * (1 - 0.55 * v) * (out ? 0.8 : 0.42),
        0.35 + 0.85 * p + i * 0.007,
        1500 + 6000 * p,
      );
      set('jetPower' + s, j * Math.pow(v, 1.2) * (out ? 0.95 : 0.6), 0.72 + 0.45 * v + i * 0.006, 900 + 6000 * v);
    }
    const rev = liner?.revPos ?? 0,
      n1 = liner ? (liner.sys.eng[0].n1 + liner.sys.eng[1].n1) / 200 : 0;
    set(
      'flyover',
      on('a320') * (rev * n1 * 0.9 + (out ? n1 * n1 * 0.9 : 0)) + on('f22') * (out ? t.power * 0.6 : 0),
      0.75 + 0.3 * Math.max(n1, on('f22') * t.power),
      out ? 9000 : 1500,
    );
    set('burner', on('f22') * Math.sqrt(clamp(t.ab)) * (out ? 1.9 : 1.25), 0.92 + 0.12 * t.ab, out ? 9000 : 2200);

    // ---------- air: grows with the square of speed, with slip, flaps, gear and speed brakes ----------
    const slip = clamp(Math.abs(t.slip) * 3),
      drag = liner ? liner.spoil : 0;
    if (h.kind === 'a320') {
      set('cabinAir', dead ? 0 : 0.75 * clamp(q, 0, 1.4), 0.8 + 0.25 * clamp(q), 1500 + 6000 * clamp(q));
      set('wind', dead ? 0 : (0.12 + 0.35 * slip) * clamp(q) * (out ? 2 : 1), 0.9 + 0.2 * q);
    } else {
      set('cabinAir', on('f22') * 0.5 * clamp(q, 0, 1.6), 0.8 + 0.4 * clamp(q), 6000);
      set(
        'wind',
        dead ? 0 : clamp(q * (h.kind === 'c172' ? 0.42 : 0.5) * (1 + 1.6 * slip), 0, 0.9),
        0.75 + 0.45 * Math.sqrt(q),
        1400 + 5000 * q,
      );
    }
    const hang = h.kind === 'c172' ? t.flapDeg / 60 : t.gear;
    set(
      'gearAir',
      dead
        ? 0
        : clamp(q * (h.kind === 'a320' ? 3 : 1.4)) *
            clamp(hang * 0.8 + drag * 0.9 + t.flapDeg / 90) *
            (t.onGround ? 0.4 : 0.9),
      0.85 + 0.3 * q,
    );
    const stalling = f.shake;
    set(
      'buffet',
      dead ? 0 : clamp(1.6 * stalling + 1.1 * drag * clamp(q * 2) + (t.onGround ? 0 : rough * 0.9)),
      0.9 + 0.3 * stalling,
    );

    // ---------- wheels ----------
    const roll = t.onGround && !dead ? clamp(t.gs / 110) : 0,
      paved = f.isPaved(f.pos.x, f.pos.z);
    set('rollout', Math.pow(roll, 0.8) * (paved ? 0.75 : 1.2), 0.55 + 0.6 * roll, paved ? 400 + 2200 * roll : 900);
    if (roll > 0 && paved) {
      // joints between the concrete slabs: main wheels follow the nose wheel
      this.roll += t.gs * 0.514 * h.dt;
      if (this.roll > 7.6) {
        this.roll %= 7.6;
        if (t.gs > 4) {
          this.play('joint', 'floor', 0.12 + 0.35 * roll, 1.1 - 0.2 * roll);
          if (h.kind !== 'c172')
            setTimeout(
              () => this.play('joint', 'floor', 0.1 + 0.25 * roll, 0.8),
              clamp(12.6 / (t.gs * 0.514), 0, 2) * 1000,
            );
        }
      }
    }
    const braking = t.onGround && t.gs > 2 && t.gs < 14 && Math.max(c.brakeL, c.brakeR) > 0.35;
    if (braking && Math.random() < h.dt * 0.8) this.play('squeal', 'floor', 0.25, 0.85 + Math.random() * 0.3);

    // ---------- things that move ----------
    const pos = liner?.conf ?? t.flapDeg / 10,
      moving = Math.abs(pos - L.flapPos) > 0.0004;
    set('motor', !dead && moving && h.kind !== 'f22' ? (liner ? 0.12 : 0.26) : 0, liner ? 1.25 : 0.95, 2500);
    L.flapPos = pos;
    const swinging = Math.abs(t.gear - L.gear) > 1e-4;
    set('gearMotor', !dead && swinging ? 0.32 : 0, 0.72, 900);
    if (swinging && (t.gear <= 0.002 || t.gear >= 0.998)) {
      this.play('clunk', 'floor', 1.1, h.kind === 'a320' ? 0.8 : 1);
      setTimeout(() => this.play('clunk', 'floor', 0.8, h.kind === 'a320' ? 0.86 : 1.08), 180);
    }
    L.gear = t.gear;
    if (c.flaps !== L.flaps) this.play('detent', 'panel', 0.55);
    if (Math.abs((c.spoiler ?? 0) - L.spoiler) > 0.24 || ((c.spoiler ?? 0) === 0 && L.spoiler > 0.02)) {
      this.play('detent', 'panel', 0.35, 1.2);
      L.spoiler = c.spoiler ?? 0;
    }
    // airliner thrust gates, fighter afterburner gate
    for (const g of liner ? [0.02, 0.8, 0.98] : h.kind === 'f22' ? [0.02, 0.8] : [])
      if (c.thr > g !== L.thr > g) this.play('detent', 'panel', 0.4, 1.15);
    L.thr = c.thr;
    L.flaps = c.flaps;
    if (t.ab > 0.02 && L.ab <= 0.02) {
      this.play('light', 'back', 1.2);
      setTimeout(() => this.play('light', 'back', 0.9, 0.92), 140);
    }
    L.ab = t.ab;

    // ---------- engine start ----------
    if (f.starting > 0 && !this.starting)
      this.play(h.kind === 'c172' ? 'pistonStart' : 'jetStart', h.kind === 'c172' ? 'front' : 'back', 0.8);
    this.starting = f.starting > 0;

    // ---------- systems ----------
    const alive = liner ? (liner.sys.ac ? 1 : liner.sys.dc ? 0.35 : 0) : h.kind === 'f22' ? 1 : 0.25;
    set('fans', dead || out ? 0 : alive * 0.24);
    if (liner) {
      // the power transfer unit barks when only one hydraulic side is running
      const one = liner.sys.eng.filter((e) => e.n2 > 20).length === 1 && liner.sys.sw.ptu && liner.onGround;
      if (one && now > L.ptu) {
        L.ptu = now + 7 + Math.random() * 6;
        this.play('ptu', 'back', 0.35);
      }
    }
    set(
      'reed',
      on('c172') && t.stallWarn ? 0.2 + 0.25 * ramp(t.alpha, 12, 17) : 0,
      0.86 + 0.22 * ramp(t.alpha, 12, 18),
    );
    set('cricket', on('a320') && h.stall ? 0.3 : 0);
    if (h.chime && now > this.quiet) {
      this.play('crc', 'roof', 0.42);
      this.quiet = now + 1.9;
    }

    // ---------- tower ----------
    if (!dead) {
      const once = (id: string, when: boolean) => when && !this.told.has(id) && !!this.told.add(id);
      if (once('go', !h.taxi && t.onGround && t.gs < 3 && f.running && this.clock > 2.5 && !this.told.has('up')))
        this.radio(h.kind, 'go');
      if (!t.onGround && t.agl > 60) this.told.add('up').delete('home');
      if (
        once(
          'land:' + RWY.airport,
          !t.onGround && t.ilsValid && t.dme < 3.6 && t.agl > 120 && t.vsFpm < 0 && Math.abs(t.locDeg) < 4,
        )
      )
        this.radio(h.kind, 'land');
      if (once('home', t.onGround && t.gs < 25 && this.told.has('up')))
        this.say(['static', `r.${h.kind}`, 'r.welcome', 'static']);
    }
    this.talk();
    L.ground = t.onGround;
  }
}
