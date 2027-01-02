import { describe, expect, it } from 'vitest';
import { ahead, type Pt, type Stand } from '../src/sim/field';
import { pushFits, pushPose, TUG } from '../src/sim/pushing';
import { box, Solids } from '../src/sim/solid';

// a stand facing north (-z) with its stop at the origin, pushed straight back and then to the left
const stand = { ref: '1', p: [[0, 80], [0, 0]], hdg: 0, bridge: null, node: 0, room: 60 } as Stand, // prettier-ignore
  WB = 12.64,
  back: Pt[] = Array.from({ length: 40 }, (_, i) => [0, WB + i * 1.5]),
  with_ = (...b: ReturnType<typeof box>[]) => {
    const s = new Solids();
    b.forEach((q) => s.add('a building', [q]));
    return pushFits(stand, back, [], WB, (q) => s.hits(q), () => 0); // prettier-ignore
  };

describe('pushback', () => {
  it('fits on an open apron', () => expect(with_()).toBe(true));
  it('needs room for the tug in front of the nose', () => {
    // nose tip 5 m in front of the wheel, tug beyond it
    expect(with_(box([0, -TUG.ahead - TUG.length / 2 - 3], 0, 40, 4, 0, 12))).toBe(true);
    expect(with_(box([0, -TUG.ahead - TUG.length / 2 - 1], 0, 40, 4, 0, 12))).toBe(false);
  });
  it('sees a house behind the tail and one beside the wing', () => {
    expect(with_(box([0, 75], 0, 10, 6, 0, 12))).toBe(false);
    expect(with_(box([18, 50], 0, 4, 10, 0, 12))).toBe(false);
    expect(with_(box([24, 50], 0, 4, 10, 0, 12))).toBe(true);
  });
  it('does not mind the bridge at the door', () => {
    const s = new Solids();
    s.add('a jet bridge', [box([-4, 0], 0, 4, 4, 0, 6)]);
    expect(pushFits(stand, back, [], WB, (q) => s.hits(q), () => 0)).toBe(true); // prettier-ignore
  });
  it('keeps the nose towards the stand while it rolls back', () => {
    for (const d of [0, 3, 20]) {
      const q = pushPose(back, stand, d);
      expect(Math.abs(Math.sin(q.hdg))).toBeLessThan(1e-6);
      expect(q.gear[1]).toBeCloseTo(WB + d);
      expect(ahead(q.gear, q.hdg, WB)[1]).toBeCloseTo(d);
    }
  });
});
