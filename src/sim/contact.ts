// The player's own aircraft against everything solid: at speed it is an accident, at walking pace it simply does not go further.
import * as THREE from 'three';
import type { Flight } from './flight';
import type { CraftId } from './route';
import { aircraft, type Block, type Solid, type Wings } from './solid';

/** Measures of the player's aircraft; `gear` is the nose wheel in front of the centre of gravity. */
export const BODY: Record<CraftId, Wings & { gear: number }> = {
  a320: {
    len: 37.6,
    dia: 3.95,
    span: 35.8,
    up: 3.9,
    wing: [12.2, 21.4, 7, 1.5, -1.25, 1.6],
    tail: [6, 5.8, 1.9, 5, 12.4, false],
    eng: [[5.75, -2, 11.7, 1.1, 4.2]],
    nose: 5.2,
    gear: 11.33,
  },
  c172: {
    len: 8.3,
    dia: 1.25,
    span: 11,
    up: 1.35,
    wing: [2.1, 2.2, 1.6, 1.1, 0.72, 0.25],
    tail: [1.5, 1.3, 0.7, 0.9, 3.4, false],
    eng: [],
    nose: 1,
    gear: 1.12,
  },
  f22: {
    len: 18.9,
    dia: 2.4,
    span: 13.6,
    up: 2.1,
    wing: [7, 13, 9, 2, 0, 0],
    tail: [2.4, 3.4, 1.5, 1.5, 8.8, false],
    eng: [],
    nose: 5,
    gear: 3.6,
  },
};
const E = new THREE.Euler();
export class Contact {
  /** touched already when looked at first, e.g. at the start: harmless until they are clear of each other */
  private known: Set<Solid> | null = null;
  private pos = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private told = 0;
  reset() {
    this.known = null;
    this.told = 0;
  }
  /** The aircraft as solid blocks. */
  static body(f: Flight, craft: CraftId): Block[] {
    const b = BODY[craft],
      hdg = -E.setFromQuaternion(f.q, 'YXZ').y,
      ground = f.pos.y - f.restHeight;
    return aircraft(b, [f.pos.x + Math.sin(hdg) * b.gear, f.pos.z - Math.cos(hdg) * b.gear], ground, hdg);
  }
  /**
   * After every step of the flight. `hits`: what is in the way of these blocks. Returns what to tell the pilot: an accident has
   * happened then, or the aircraft has been stopped.
   */
  step(dt: number, f: Flight, craft: CraftId, hits: (b: Block[]) => Solid[]): string | null {
    this.told -= dt;
    if (f.crashed) return null;
    // put somewhere else, not flown there: a new start
    if (this.pos.distanceTo(f.pos) > 30 + f.vel.length() * 4 * dt) this.known = null;
    const now = hits(Contact.body(f, craft));
    if (!this.known) {
      this.known = new Set(now);
      this.pos.copy(f.pos);
      this.q.copy(f.q);
    }
    for (const s of this.known) if (!now.includes(s)) this.known.delete(s);
    const s = now.find((o) => !this.known.has(o));
    if (!s) {
      this.pos.copy(f.pos);
      this.q.copy(f.q);
      return null;
    }
    const speed = Math.hypot(f.vel.x, f.vel.z);
    if (!f.onGround || speed > 2.5) {
      f.collide(`Hit ${s.what}`);
      return null;
    }
    // back to where it was still free
    f.pos.copy(this.pos);
    f.q.copy(this.q);
    f.vel.set(0, 0, 0);
    f.om.set(0, 0, 0);
    if (this.told > 0) return null;
    this.told = 4;
    return `Blocked by ${s.what}`;
  }
}
