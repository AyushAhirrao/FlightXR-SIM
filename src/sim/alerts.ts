// What the aircraft says and warns about: radio-altitude callouts, V-speeds, ground proximity, stall, overspeed and
// system failures. Pure logic, no audio: step() returns the names of the sounds to play. Rules follow the published
// GPWS modes, simplified to one boundary each.
import type { Airliner } from './a320';
import { CONF } from './a320';
import type { Flight } from './flight';

export type CraftKind = 'c172' | 'f22' | 'a320';
export type Level = 'warning' | 'caution' | 'info';
export type Notice = [text: string, level: Level];

const HEIGHTS = [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10];
export const V1 = 135,
  VR = 140;

/** Messages of the airliner's warning display, most serious first. */
export function ecam(f: Airliner): Notice[] {
  const w: Notice[] = [],
    s = f.sys,
    t = f.tel,
    c = f.ctl,
    ready = s.eng.every((e) => e.run);
  if (s.sw.fire1 || s.sw.fire2) w.push(['ENG FIRE P/B PUSHED', 'warning']);
  if (t.ias > overspeed(f) + 4) w.push(['OVERSPEED', 'warning']);
  if (f.floor) w.push([c.flaps < 4 ? 'A.FLOOR  MORE FLAPS' : 'A.FLOOR  SPEED LOW', 'caution']);
  if (f.onGround && ready && c.thr > 0.7 && t.ias < 100) {
    if (c.flaps < 1 || c.flaps > 3) w.push(['CONFIG  FLAPS NOT IN T.O', 'warning']);
    if (c.park) w.push(['CONFIG  PARK BRK ON', 'warning']);
    if (c.spoiler > 0.05) w.push(['CONFIG  SPD BRK NOT RET', 'warning']);
  }
  if (t.gear < 0.5 && t.agl < 230 && t.vsFpm < 0) w.push(['L/G GEAR NOT DOWN', 'warning']);
  s.eng.forEach((e, i) => {
    if (!e.run)
      w.push([`ENG ${i + 1} ${e.lit ? 'STARTING' : 'OFF'}`, e.lit ? 'info' : f.onGround ? 'caution' : 'warning']);
  });
  if (s.hyd.g < 0.5) w.push(['HYD G SYS LO PR', 'caution']);
  if (s.hyd.b < 0.5) w.push(['HYD B SYS LO PR', 'caution']);
  if (s.hyd.y < 0.5) w.push(['HYD Y SYS LO PR', 'caution']);
  if (s.align < 1) w.push(['IR ALIGNING', 'caution']);
  if (!s.sw.pumpL1 && !s.sw.pumpL2) w.push(['FUEL L TK PUMPS OFF', 'caution']);
  if (!s.sw.pumpR1 && !s.sw.pumpR2) w.push(['FUEL R TK PUMPS OFF', 'caution']);
  if (t.fuel < 1200) w.push(['FUEL LO LVL', 'caution']);
  return w;
}

/** Highest allowed speed for the present flaps, gear and Mach number, kt. */
export function overspeed(f: Airliner) {
  const t = f.tel,
    flap = CONF[Math.min(4, Math.ceil(f.conf - 0.02))].vfe;
  return Math.min(flap, t.gear > 0.05 ? 280 : 350, t.mach > 0.6 ? (t.ias / t.mach) * 0.82 : 350);
}

export class Alerts {
  /** continuous sounds */
  stall = false;
  chime = false;
  /** lamps on the glareshield; pushing them silences the sound and puts them out */
  warning = false;
  caution = false;
  notices: Notice[] = [];

  private known = new Set<string>();
  private agl = NaN;
  private wait: Record<string, number> = {};
  private once = new Set<string>();
  private peak = 0;
  private wasAp = false;
  private wasGround = true;
  private t = 0;

  reset() {
    Object.assign(this, { stall: false, chime: false, warning: false, caution: false, notices: [], agl: NaN, peak: 0 });
    this.known.clear();
    this.once.clear();
    this.wait = {};
    this.wasAp = false;
    this.wasGround = true;
    this.t = 0;
  }
  acknowledge() {
    this.chime = this.warning = this.caution = false;
  }

  /** `clear`: height above the ground expected about 14 s ahead on the present path, m. */
  step(dt: number, f: Flight, kind: CraftKind, clear = 1e4): string[] {
    const say: string[] = [],
      t = f.tel,
      ft = t.agl * 3.281,
      was = this.agl;
    this.agl = ft;
    this.t += dt;
    if (f.crashed) {
      this.stall = this.chime = false;
      return say;
    }
    const every = (id: string, secs: number) => {
      if (this.t < (this.wait[id] ?? -1)) return false;
      this.wait[id] = this.t + secs;
      return true;
    };
    const speak = (id: string, secs: number, ...lines: string[]) => {
      if (every(id, secs)) say.push(...lines);
    };
    const first = (id: string) => !this.once.has(id) && !!this.once.add(id);
    const jet = kind !== 'c172',
      air = kind === 'a320' ? (f as Airliner) : null;
    if (f.onGround !== this.wasGround) {
      this.wasGround = f.onGround;
      this.peak = 0;
      if (f.onGround) this.once.clear();
    }
    if (!f.onGround) this.peak = Math.max(this.peak, ft);

    this.stall = jet && kind === 'a320' && t.stallWarn;
    if (this.stall && every('stall', 2.4)) say.push('v.stall');

    // ---- ground proximity: only the most urgent one speaks ----
    if (jet && !f.onGround && !this.stall && this.t > 3) {
      const down = -t.vsFpm,
        landing = t.gear > 0.9 && (!air || f.ctl.flaps >= 3),
        aligned = t.ilsValid && Math.abs(t.locDeg) < 3 && t.dme < 6;
      if (ft < 2500 && ft > 30 && down > 1600 + ft * 2.1) speak('pull', 1.7, 'whoop', 'v.pullup');
      else if (!landing && clear < (air ? 45 : 8) && ft > 60) speak('pull', 2.6, 'v.terrain', 'v.pullup');
      else if (ft < 2500 && ft > 30 && down > 1150 + ft * 1.55) speak('sink', 2.2, 'v.sink');
      else if (air && t.gear < 0.1 && ft < 500 && ft > 30 && t.ias < 190 && t.vsFpm < 100) speak('low', 3, 'v.gear');
      else if (air && t.gear > 0.9 && f.ctl.flaps < 3 && ft < 245 && ft > 30 && t.ias < 160 && t.vsFpm < 0)
        speak('low', 3, 'v.flaps');
      else if (!landing && this.peak < 1100 && this.peak > 100 && this.peak - ft > this.peak * 0.12 && t.vsFpm < -150)
        speak('dont', 2.5, 'v.dontsink');
      else if (aligned && landing && ft < 1000 && ft > 100 && t.gs_dev > 0.75) speak('gs', 3, 'v.glideslope');
      if (air && Math.abs(t.bank) > (ft < 150 ? 12 + ft * 0.16 : 45)) speak('bank', 3.5, 'v.bank');
      if (!air && Math.abs(t.g) > 9.1) speak('g', 2.5, 'v.overg');
      if (!air && t.fuel < 900 && first('bingo')) say.push('v.bingo');
    }

    // ---- airliner crew calls ----
    if (air) {
      const a = air.ap;
      if (this.wasAp && !a.on) say.push('cavalry');
      this.wasAp = a.on;
      if (f.onGround && f.running && f.ctl.thr > 0.6 && f.ctl.rev === 0) {
        if (t.ias > 100 && first('100')) say.push('v.kt100');
        if (t.ias > V1 && first('v1')) say.push('v.v1');
        if (t.ias > VR && first('vr')) say.push('v.rotate');
      }
      if (!f.onGround && ft > 40 && ft < 400 && t.vsFpm > 500 && this.once.has('vr') && first('climb'))
        say.push('v.climb');
      if (!f.onGround && t.vsFpm < 0 && was > ft) {
        const ils = t.ilsValid && t.dme < 5;
        for (const h of HEIGHTS) {
          if (!(was > h && ft <= h) || !every('h' + h, 20)) continue;
          if (h === 300 && ils) say.push('v.above');
          else if (h === 200 && ils) say.push('v.minimum');
          else if (h === 10 && f.ctl.thr > 0.05 && !a.athr) say.push('v.retard');
          else say.push('v.' + h);
          if (h === 20) say.push('v.retard');
          break;
        }
      }

      // ---- failures: new ones ring and light the lamps ----
      const all = ecam(air),
        now = new Set(all.map((n) => n[0]));
      this.notices = all;
      if (this.t > 1)
        for (const [text, level] of all) {
          if (this.known.has(text) || level === 'info' || !air.sys.dc) continue;
          if (level === 'warning') this.warning = this.chime = true;
          else if (!f.onGround || f.running) {
            this.caution = true;
            say.push('chime');
          }
        }
      this.known = now;
      if (!all.some((n) => n[1] === 'warning')) this.warning = this.chime = false;
      if (!all.some((n) => n[1] === 'caution')) this.caution = false;
    }
    return say;
  }
}
