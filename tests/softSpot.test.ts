import { describe, expect, it } from 'vitest';
import { AI, COURT, POSITIONS } from '../src/config';
import { softSpot } from '../src/ai/softSpot';
import type { Digger } from '../src/ai/openShot';
import type { HandsUp } from '../src/game/softShot';

// Where an AI hitter puts a tip (src/ai/softSpot.ts): the floor the defence is furthest from in time.

const NET = COURT.netHeightMen;
const speed = POSITIONS.L.approachSpeed;
const at = (x: number, z: number, ready = AI.defence.hitReact): Digger => ({ x, z, ready, speed });
/** met 0.8 m off the net, 0.7 m over it, by a left side hitter of the home team */
const FROM = { x: -3.4, y: NET + 0.7, z: 0.8 };
const block: HandsUp[] = [
  { x: -3.4, half: 0.35, top: () => NET + 0.45 },
  { x: -2.6, half: 0.35, top: () => NET + 0.45 },
];
const spot = (diggers: Digger[], hands = block, rand = () => 0.5) => softSpot(AI, 'tip', FROM, -1, NET, diggers, hands, rand);

describe('an AI tip', () => {
  /** perimeter, everybody at 6 m or deeper: nobody behind the block */
  const deep = [at(-4, -6), at(0, -8), at(4, -6), at(3.4, -5)];

  it('goes into the hole behind the block when their defence is back, and nobody gets there', () => {
    const s = spot(deep);
    expect(Math.abs(s.z)).toBeLessThan(COURT.attackLine + 0.6);
    expect(s.margin).toBeGreaterThan(AI.softShot.open);
  });

  it('goes away from a defender who came up behind the block, and is not worth it with one on each side', () => {
    const covered = [...deep, at(-3, -2.2)];
    const s = spot(covered);
    expect(Math.hypot(s.x + 3, s.z + 2.2)).toBeGreaterThan(1.5);
    expect(s.margin).toBeLessThan(spot(deep).margin);
    expect(spot([...covered, at(0, -2.2), at(3, -2.2)]).margin).toBeLessThan(AI.softShot.open);
  });

  it('counts on nobody who is still in the air at the net', () => {
    const up = [...deep, at(-2.6, -0.5, 0.9)];
    expect(spot(up).margin).toBeCloseTo(spot(deep).margin, 1);
  });

  it('stays inside the lines and on their side, wherever the hitter is', () => {
    for (const x of [-4.4, 0, 4.4])
      for (const r of [0, 0.5, 0.999]) {
        const s = softSpot(AI, 'roll', { ...FROM, x }, 1, NET, [at(0, 6)], [], () => r);
        expect(Math.abs(s.x)).toBeLessThan(COURT.halfWidth);
        expect(s.z).toBeGreaterThan(0);
      }
  });
});
