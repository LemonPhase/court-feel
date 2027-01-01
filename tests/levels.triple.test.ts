import { describe, expect, it } from 'vitest';
import { AI, PLAYER, type LevelId } from '../src/config';
import type { MiniRally } from '../src/game/modes/miniRally';
import type { Athlete } from '../src/game/athlete';
import type { Touch } from '../src/game/ballEntity';
import { headlessGame } from './headlessGame';

// One of the facts a level has to keep (`tests/levels.test.ts`), in a file of its own because it plays hours of rallies: the
// files of a suite run side by side, the tests in one of them do not.

describe('a Pro block goes up three on a high ball to a pin (`AI.wing.triple`)', () => {
  /** an all-AI Mini Rally at `level`: on each high set to a pin (the hitter meets it 1.2 s or more after the set), how many blockers were up at the hit */
  const blocks = (level: LevelId, seconds: number) => {
    const game = headlessGame('rally', 'L', 13, { level, autoUser: true });
    const mode = game.mode as MiniRally;
    const ups: number[] = [];
    let set: Touch | null = null;
    let last: Touch | null = null;
    for (let f = 0; f < seconds * 60; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (!lt || lt === last) continue;
      last = lt;
      if (lt.kind === 'set') set = lt;
      if (lt.kind !== 'spike' || !set || lt.side !== set.side || lt.t - set.t < 1.2 || Math.abs(game.sim.ball.pos.x) < 2.5) continue;
      const them = lt.side === 1 ? mode.away : mode.home;
      ups.push(them.frontRow().filter((a) => a.state === 'air' && a.action?.kind === 'block').length);
    }
    return ups;
  };

  it('a Pro triple block goes up as one wall from the pin: three up, shoulder to shoulder, nobody through anybody', () => {
    // (MatusGib, 2026-12-17: "there are gaps and overlapping players, the block should close to the
    // pin, not the middle blocker". Before: the far wing closed on our middle on its way, often 1-1.4 m
    // off it or never up, and ran through it on the floor)
    let closest = Infinity;
    let triples = 0;
    let threeUp = 0;
    const gaps: number[] = [];
    let onTime = 0;
    for (const seed of [13, 14, 15, 16, 17, 18]) {
      const game = headlessGame('rally', 'L', seed, { level: 'pro', autoUser: true });
      const mode = game.mode as MiniRally;
      let set: Touch | null = null;
      let last: Touch | null = null;
      let called = false;
      let near = Infinity;
      // the far wing, the one who comes the longest way, and when it left the floor
      let far: Athlete | null = null;
      let farUp = Infinity;
      for (let f = 0; f < 900 * 60; f++) {
        game.frame();
        const lt = game.sim.ball.lastTouch;
        if (set && lt === set) {
          // their set in the air: our triple block called, and how close any two of our front row come
          const us = set.side === 1 ? mode.away : mode.home;
          const fr = us.frontRow();
          const joins = fr.find((a) => us.tripleSpot(a) !== null);
          if (joins) {
            called = true;
            far = joins;
          }
          if (far?.state === 'air') farUp = Math.min(farUp, game.sim.simTime);
          for (let i = 0; i < fr.length; i++)
            for (let k = i + 1; k < fr.length; k++)
              near = Math.min(near, Math.hypot(fr[i]!.pos.x - fr[k]!.pos.x, fr[i]!.pos.z - fr[k]!.pos.z));
        }
        if (!lt || lt === last) continue;
        last = lt;
        if (lt.kind === 'set') {
          set = lt;
          called = false;
          near = Infinity;
          far = null;
          farUp = Infinity;
          continue;
        }
        if (lt.kind !== 'spike' || !set || lt.side !== set.side || !called) continue;
        triples++;
        if (game.sim.simTime - farUp >= 0.2) onTime++;
        closest = Math.min(closest, near);
        const us = lt.side === 1 ? mode.away : mode.home;
        const r = Math.sign(game.sim.ball.pos.x);
        const up = us
          .frontRow()
          .filter((a) => a.state === 'air' && a.action?.kind === 'block')
          .map((a) => a.pos.x)
          .sort((a, b) => r * b - r * a);
        if (up.length === 3) threeUp++;
        for (let i = 1; i < up.length; i++) gaps.push(Math.abs(up[i - 1]! - up[i]!));
      }
    }
    gaps.sort((a, b) => a - b);
    expect(triples).toBeGreaterThan(30);
    expect(threeUp / triples).toBeGreaterThan(0.95);
    // the far wing is up with them, not still on its way (MatusGib, 2026-12-19: "late a lot, which
    // leaves a gap"): off the floor at least 0.2 s before the hit. Before: 31 times in 47
    expect(onTime / triples).toBeGreaterThan(0.9);
    // hands to hands: a blocker's hands stop a ball within `handHalf` of them, so two blockers within
    // twice that leave no seam between them
    expect(gaps[gaps.length >> 1]!).toBeLessThanOrEqual(2 * AI.defence.handHalf);
    expect(gaps.filter((d) => d <= 2 * AI.defence.handHalf).length / gaps.length).toBeGreaterThan(0.6);
    // and few of them wide open. (It was nine in ten under 0.8 m, which is the same as under about 10%
    // this wide. But about 1 gap in 14 is, so other seeds of the same game went over it about 3 times
    // in 10. The higher bar and the six matches are the cure. Measured 2026-12-26: 7% of 748 gaps; with
    // the far wing late, before 2026-12-19, 18% of 447. The cost: a slip to 10-15% wide mostly gets
    // through, as with `AI.wing.short` at 1.2 m, 11%)
    expect(gaps.filter((d) => d >= 0.8).length / gaps.length).toBeLessThan(0.15);
    // and never closer than shoulder to shoulder, on the floor or in the air
    expect(closest).toBeGreaterThan(PLAYER.shoulder - 0.01);
  }, 600_000);

  it('at Pro some high pin sets meet three blockers; at College never more than two', () => {
    const pro = blocks('pro', 1200);
    expect(pro.length).toBeGreaterThan(10);
    expect(pro.filter((n) => n === 3).length).toBeGreaterThan(0);
    const college = blocks('college', 1200);
    expect(college.length).toBeGreaterThan(10);
    expect(college.every((n) => n <= 2)).toBe(true);
  }, 300_000);
});
