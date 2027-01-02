// One thumbstick, two jobs: sideways is rudder and nosewheel, forward and back is power. A thumb never moves along a perfectly
// straight line, so only one of the two listens at a time. Steering must never touch the throttle.

const DEAD = 0.18,
  /** how far the stick goes before it means power */
  PUSH = 0.3,
  /** no power for this long after steering: a thumb going from left to right passes above or below the middle, s */
  REST = 0.25;
const live = (v: number) => (Math.abs(v) < DEAD ? 0 : (Math.sign(v) * (Math.abs(v) - DEAD)) / (1 - DEAD));

export class Thumb {
  /** what the stick is used for until it comes back */
  use: 'yaw' | 'power' | null = null;
  private rest = 0;
  /** rudder, right is positive */
  yaw = 0;
  /** rate of change of the throttle, more is positive; a light push is for small corrections */
  power = 0;

  /** `x` right and `y` back, as the controller gives them. */
  read(x: number, y: number, dt: number) {
    const ax = Math.abs(x),
      ay = Math.abs(y);
    this.rest = Math.max(0, this.rest - dt);
    if (this.use === 'yaw' && ax < DEAD) {
      this.use = null;
      this.rest = REST;
    } else if (this.use === 'power' && (ay < DEAD || (ax > PUSH && ax > ay))) this.use = null;
    if (!this.use) {
      if (ax >= DEAD && ax > ay * 0.7) this.use = 'yaw';
      else if (ay > PUSH && ax <= ay * 0.7 && !this.rest) this.use = 'power';
    }
    this.yaw = this.use === 'yaw' ? live(x) : 0;
    const p = this.use === 'power' ? -live(y) : 0;
    this.power = p * Math.abs(p);
  }
  clear() {
    this.use = null;
    this.yaw = this.power = this.rest = 0;
  }
}
