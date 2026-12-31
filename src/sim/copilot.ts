// The other pilot: watches the flight, makes the standard calls, works gear, flaps and lights at the right moment, minds the
// Cessna's throttle, and can fly the whole trip. No graphics or sound in here: step() returns what is said and done.
import type { Airliner } from './a320';
import type { AutoFlight, Stage } from './autoflight';
import type { Flight } from './flight';
import { NM, PERF } from './route';

export type CrewMode = 'off' | 'assist' | 'fly';
export type Reach = 'gear' | 'flaps' | 'throttle' | 'panel' | 'yoke';
export interface CrewAct {
  /** voice line in the sound bank and the same in words */
  say?: string;
  text?: string;
  /** control the hand goes to */
  reach?: Reach;
  flaps?: number;
  gear?: boolean;
  lights?: boolean;
  /** A320 speed brake, 0..1 */
  brake?: number;
}

export class Copilot {
  mode: CrewMode = 'assist';
  /** last line spoken, for the tablet */
  last = '';
  log: string[] = [];
  private stage: Stage = 'parked';
  private leg = 1;
  private done = new Set<string>();
  private wait = 0;
  private t = 0;
  private wasAp = false;

  reset() {
    this.done.clear();
    this.stage = 'parked';
    this.leg = 1;
    this.wait = 1.5;
    this.t = 0;
    this.last = '';
    this.log = [];
    this.wasAp = false;
  }

  step(dt: number, f: Flight, craft: 'c172' | 'a320', nav: AutoFlight): CrewAct | null {
    this.t += dt;
    this.wait -= dt;
    if (this.mode === 'off' || f.crashed || !nav.plan || this.wait > 0) return null;
    const act = this.decide(f, craft, nav);
    if (!act) return null;
    // one thing at a time, with a natural pause between them
    this.wait = act.reach ? 2.6 : 2;
    if (act.text) {
      this.last = act.text;
      this.log.unshift(act.text);
      this.log.length = Math.min(this.log.length, 12);
    }
    return act;
  }
  private first(id: string) {
    if (this.done.has(id)) return false;
    this.done.add(id);
    return true;
  }

  private decide(f: Flight, craft: 'c172' | 'a320', nav: AutoFlight): CrewAct | null {
    const t = f.tel,
      c = f.ctl,
      bus = craft === 'a320',
      ft = t.agl * 3.281,
      go = nav.toGo / NM,
      perf = PERF[craft],
      s = nav.stage;
    if (s !== this.stage) {
      this.stage = s;
      if (s === 'descent' && this.first('tod')) return { say: 'c.descent', text: 'Top of descent. Starting down.' };
      if (s === 'cruise' && this.first('toc')) return { say: 'c.cruise', text: 'Level at cruise altitude.' };
    }
    const ap = bus ? (f as Airliner).ap.on : nav.on;
    if (ap !== this.wasAp) {
      this.wasAp = ap;
      if (ap && this.first('ap'))
        return { say: 'c.autopilot', text: 'Autopilot engaged, following the route.', reach: 'panel' };
    }

    // ---- on the ground before take-off ----
    if (s === 'parked' && f.running) {
      const want = bus ? 2 : 1;
      if (this.first('hello'))
        return this.mode === 'fly'
          ? { say: 'c.mycontrol', text: 'I have control. Sit back and watch.' }
          : { say: 'c.hello', text: 'Good to go. I will handle gear, flaps and calls.' };
      if (c.flaps !== want && this.first('toflaps'))
        return {
          flaps: want,
          reach: 'flaps',
          say: bus ? 'c.flaps2' : 'c.flaps10',
          text: `Flaps ${bus ? '2' : '10'} set for take-off.`,
        };
      if (this.first('lights')) return { lights: true, reach: 'panel' };
      if (this.first('before')) return { say: 'c.before', text: 'Before take-off checklist complete.' };
      return null;
    }
    if (s === 'takeoff' || s === 'climb') {
      if (f.onGround && t.ias > (bus ? 80 : 40) && this.first('alive'))
        return { say: bus ? 'c.eighty' : 'c.airspeed', text: bus ? 'Eighty knots.' : 'Airspeed alive.' };
      if (!bus && f.onGround && t.ias > 54 && this.first('vr')) return { say: 'c.rotate', text: 'Rotate.' };
      if (bus && !f.onGround && t.vsFpm > 400 && ft > 60 && c.gearDown && this.first('gearup'))
        return { gear: false, reach: 'gear', say: 'c.gearup', text: 'Positive climb. Gear up.' };
    }
    if ((s === 'takeoff' || s === 'climb' || s === 'cruise') && !f.onGround && go > perf.join + 6.5) {
      if (ft > (bus ? 1000 : 300) && c.flaps > 0) {
        if (!bus && t.ias > 68) return { flaps: 0, reach: 'flaps', say: 'c.flapsup', text: 'Flaps up.' };
        if (bus && c.flaps > 1 && t.ias > 158) return { flaps: 1, reach: 'flaps', say: 'c.flaps1', text: 'Flaps 1.' };
        if (bus && c.flaps === 1 && t.ias > 192)
          return { flaps: 0, reach: 'flaps', say: 'c.flapsup', text: 'Flaps up. After take-off checklist complete.' };
      }
    }
    if (nav.leg !== this.leg) {
      this.leg = nav.leg;
      const n = nav.next;
      if (n?.kind === 'beacon') return { say: 'c.next', text: `Next: ${n.name}.` };
      if (n?.id === 'JOIN' && this.first('join'))
        return { say: 'c.turnfinal', text: 'Turning towards the final approach.' };
    }

    // ---- too much speed on the way down: speed brake ----
    if (bus && !f.onGround && s !== 'climb' && s !== 'takeoff') {
      const extra = t.ias - Math.max(nav.guide.spd, (f as Airliner).vls + 5);
      if (c.spoiler < 0.05 && extra > 14 && c.thr <= 0.66 && c.flaps < 3 && ft > 1200)
        return { brake: 1, reach: 'throttle', say: 'c.speedbrake', text: 'Speed brake.' };
      if (c.spoiler > 0.05 && (extra < 5 || c.flaps >= 3 || ft < 1100)) return { brake: 0, reach: 'throttle' };
    }

    // ---- approach: slow down in steps ----
    if (
      !f.onGround &&
      (s === 'approach' || s === 'landing' || go < perf.join + 6) &&
      nav.along > nav.plan.length * 0.3
    ) {
      if (bus) {
        const step: [flaps: number, vmax: number, miles: number, say: string, text: string][] = [
          [1, 212, perf.join + 6, 'c.flaps1', 'Flaps 1.'],
          [2, 196, perf.join + 0.5, 'c.flaps2', 'Flaps 2.'],
          [3, 181, 7.5, 'c.flaps3', 'Flaps 3.'],
          [4, 172, 6.2, 'c.flapsfull', 'Flaps full.'],
        ];
        if (!c.gearDown && go < 8.6 && t.ias < 240)
          return { gear: true, reach: 'gear', say: 'c.geardown', text: 'Gear down.' };
        for (const [n, vmax, miles, say, text] of step)
          if (c.flaps === n - 1 && t.ias < vmax && go < miles) return { flaps: n, reach: 'flaps', say, text };
      } else {
        const step: [number, number, number, string, string][] = [
          [1, 108, perf.join + 0.3, 'c.flaps10', 'Flaps 10.'],
          [2, 84, 3.6, 'c.flaps20', 'Flaps 20.'],
          [3, 82, 2.4, 'c.flaps30', 'Flaps 30.'],
        ];
        for (const [n, vmax, miles, say, text] of step)
          if (c.flaps === n - 1 && t.ias < vmax && go < miles) return { flaps: n, reach: 'flaps', say, text };
      }
      if (t.ilsValid && Math.abs(t.locDeg) < 1.5 && go < perf.join && this.first('loc'))
        return { say: 'c.localizer', text: 'Lined up with the runway.' };
      const ready = bus ? c.flaps === 4 && t.gear > 0.98 : c.flaps === 3;
      if (ready && go < 5 && this.first('landing')) return { say: 'c.landing', text: 'Landing checklist complete.' };
      // the calls that keep people alive
      if (ft < 1500 && ft > 80) {
        const fast = t.ias - perf.final;
        if (fast > 18 && this.every('fast', 9)) return { say: 'c.fast', text: 'Too fast. Reduce power.' };
        if (fast < -7 && this.every('slow', 6)) return { say: 'c.slow', text: 'Too slow. Add power.' };
        if (t.ilsValid && t.gs_dev > 0.8 && this.every('low', 9))
          return { say: 'c.low', text: 'We are low. Level off.' };
        if (t.ilsValid && t.gs_dev < -0.8 && this.every('high', 9))
          return { say: 'c.high', text: 'We are high. Descend a little faster.' };
      }
    }
    if (s === 'landed') {
      if (this.first('down')) return { say: 'c.touchdown', text: 'Touchdown. Brakes.' };
      if (t.gs < 30 && c.flaps > 0) return { flaps: 0, reach: 'flaps', say: 'c.flapsup', text: 'Flaps up.' };
      if (t.gs < 3 && this.first('end')) return { say: 'c.welcome', text: 'Welcome to your destination. Nice flight.' };
    }
    return null;
  }
  private until: Record<string, number> = {};
  private every(id: string, secs: number) {
    if (this.t < (this.until[id] ?? -1)) return false;
    this.until[id] = this.t + secs;
    return true;
  }
}
