// The tower: one runway, one aircraft at a time. The player and all other flights ask the same way and get it in turn. Arrivals go
// first because they cannot wait; who is ready for departure gets it in the order in which they came to the holding point.

/** What keeps somebody waiting. */
export type Why = '' | 'landing' | 'departing' | 'queue';
interface Asking {
  /** seconds until the threshold, for arrivals */
  eta: number;
  land: boolean;
  since: number;
  seen: number;
}

/** A departure needs this long from the holding point into the air, s. */
const TAKE_OFF = 75,
  /** between two departures, s */
  WAKE = 25;

export class Tower {
  private now = 0;
  private asking = new Map<unknown, Asking>();
  private freeSince = -1e9;
  private lastWasGo = false;
  /** who has the runway */
  holder: unknown = null;
  private doing: 'land' | 'go' = 'go';

  tick(dt: number) {
    this.now += dt;
    // nobody has to say that they no longer want it
    for (const [k, a] of this.asking) if (this.now - a.seen > 2) this.asking.delete(k);
  }
  /** Asked again and again until the answer is yes. `eta`: seconds to the threshold, for somebody who is landing. */
  ask(who: unknown, land = false, eta = 0): boolean {
    if (this.holder === who) return true;
    const a = this.asking.get(who) ?? { since: this.now, land, eta, seen: 0 };
    Object.assign(a, { land, eta, seen: this.now });
    this.asking.set(who, a);
    if (this.why(who)) return false;
    this.take(who, land ? 'land' : 'go');
    return true;
  }
  /** Why somebody who asks has to wait; empty when the runway is theirs. */
  why(who: unknown): Why {
    if (this.holder === who) return '';
    if (this.holder !== null) return this.doing === 'land' ? 'landing' : 'departing';
    const me = this.asking.get(who);
    if (!me) return 'queue';
    for (const [k, a] of this.asking) {
      if (k === who) continue;
      if (me.land ? a.land && a.eta < me.eta : a.land && a.eta < TAKE_OFF) return 'landing';
      if (!me.land && !a.land && a.since < me.since) return 'queue';
    }
    if (me.land) return me.eta < 60 ? '' : 'queue';
    return this.lastWasGo && this.now - this.freeSince < WAKE ? 'departing' : '';
  }
  /** Somebody is on the runway, with or without permission. */
  take(who: unknown, doing: 'land' | 'go' = 'go') {
    this.holder = who;
    this.doing = doing;
    this.asking.delete(who);
  }
  /** Off the runway, or in the air and away. */
  leave(who: unknown) {
    this.asking.delete(who);
    if (this.holder !== who) return;
    this.holder = null;
    this.freeSince = this.now;
    this.lastWasGo = this.doing === 'go';
  }
  /** May another arrival be sent in that reaches the threshold after `eta` seconds? */
  room(eta: number) {
    if (this.holder !== null && this.doing === 'go') return false;
    for (const a of this.asking.values()) if (!a.land || Math.abs(a.eta - eta) < 110) return false;
    return true;
  }
  reset() {
    this.asking.clear();
    this.holder = null;
    this.freeSince = -1e9;
    this.lastWasGo = false;
  }
}
