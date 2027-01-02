// Is there room to push an airliner back from a stand? The whole aircraft and the tug in front of it are moved along the way
// in thought, and nothing of them may touch a building.
import { BODY } from './contact';
import { ahead, bearing, type Pt, type Stand, turnTo } from './field';
import { aircraft, type Block, box, type Solid, type Wings } from './solid';

/** m between the points of a pushback */
export const PUSH_STEP = 1.5;
/** From the nose wheel to the middle of the tug, and its size with a little air around it. */
export const TUG = { ahead: 7.4, width: 3.4, length: 8 };

/** Main wheels and heading after `s` metres: the nose points the way it came from, eased in over the first metres. */
export function pushPose(back: Pt[], stand: Stand, s: number): { gear: Pt; hdg: number } {
  const k = s / PUSH_STEP,
    i = Math.min(back.length - 2, Math.floor(k)),
    a = back[i],
    b = back[i + 1],
    u = Math.min(1, k - i),
    dir = (j: number) => bearing(back[Math.min(back.length - 1, j + 3)], back[Math.max(0, j - 2)]),
    h0 = s > 0 ? dir(i) : stand.hdg,
    hdg = h0 + turnTo(h0, dir(i + 1)) * u;
  return {
    gear: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u],
    hdg: s < 6 ? stand.hdg + turnTo(stand.hdg, hdg) * (s / 6) : hdg,
  };
}
export const tugBlock = (nose: Pt, hdg: number, y: number): Block =>
  box(ahead(nose, hdg, TUG.ahead), hdg, TUG.width, TUG.length, y + 0.3, y + 2.6);

export type Hits = (b: Block[]) => Solid[];
/**
 * `hits`: what stands in the way of these blocks. The bridge at the door is there before the start and moves away; it does not
 * count. `wheelbase`: from the nose wheel to the main wheels.
 */
export function pushFits(
  s: Stand,
  back: Pt[],
  out: Pt[],
  wheelbase: number,
  hits: Hits,
  ground: (x: number, z: number) => number,
  shape: Wings = BODY.a320,
): boolean {
  const near = new Set<Solid>(),
    at = (nose: Pt, hdg: number, tug: boolean) => {
      const y = ground(...nose);
      return hits([...aircraft(shape, nose, y, hdg), ...(tug ? [tugBlock(nose, hdg, y)] : [])]);
    },
    stop = s.p[s.p.length - 1];
  for (const q of at(stop, s.hdg, true)) {
    if (!/bridge/.test(q.what)) return false;
    near.add(q);
  }
  for (let d = PUSH_STEP; d <= (back.length - 1) * PUSH_STEP; d += PUSH_STEP * 2) {
    const { gear, hdg } = pushPose(back, s, d);
    if (at(ahead(gear, hdg, wheelbase), hdg, true).some((q) => !near.has(q))) return false;
  }
  // and the first part of the way under its own power
  let d = 0;
  for (let i = 3; i < out.length - 3 && d < 220; i += 3) {
    d += Math.hypot(out[i][0] - out[i - 3][0], out[i][1] - out[i - 3][1]);
    const hdg = bearing(out[i - 2], out[i + 2]);
    if (at(ahead(out[i], hdg, wheelbase), hdg, false).length) return false;
  }
  return true;
}
