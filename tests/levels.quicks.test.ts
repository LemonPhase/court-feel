import { describe, expect, it } from 'vitest';
import type { LevelId } from '../src/config';
import type { MiniRally } from '../src/game/modes/miniRally';
import { QUICK } from '../src/game/plays';
import type { Touch } from '../src/game/ballEntity';
import { headlessGame } from './headlessGame';

// One of the facts a level has to keep (`tests/levels.test.ts`), in a file of its own because it plays hours of rallies: the
// files of a suite run side by side, the tests in one of them do not.

describe('the middle moves its quick around the better the league (`AI.middleRoute`)', () => {
  /** an all-AI Mini Rally at `level` for `seconds`: where each AI middle's attack was run (its quick's `inFront`, m from the setter) */
  const quicks = (level: LevelId, seconds: number, seed = 11) => {
    const game = headlessGame('rally', 'L', seed, { level, autoUser: true });
    const mode = game.mode as MiniRally;
    // (no plays: a play gives the middle its route, and this is the middle's own quick)
    for (const team of [mode.home, mode.away]) Object.assign(team.ai.plays, { free: 0, receive: 0 });
    const seen: number[] = [];
    let last: Touch | null = null;
    for (let f = 0; f < seconds * 60; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (!lt || lt === last || (lt.kind !== 'spike' && lt.kind !== 'tip')) continue;
      last = lt;
      for (const team of [mode.home, mode.away]) {
        const mb = team.players.get('MB');
        if (mb && lt.athlete === mb) seen.push(team.brains.get(mb)!.hitter!.inFront ?? Infinity);
      }
    }
    return seen;
  };

  it('a Pro middle mixes its quicks (the 1, the push, the shoot, the back 1); a Rec middle only hits the 1', () => {
    // (Infinity: no route drawn yet, the 1 by default)
    const one = (x: number) => x === Infinity || x === QUICK.inFront;
    // (two matches: a middle hits 8 to 34 balls in one of 40 minutes, and 8 was too few to go by)
    const pro = [...quicks('pro', 2400), ...quicks('pro', 2400, 21)];
    expect(pro.length).toBeGreaterThan(8);
    // (the push and the shoot further out than the 1, the back 1 behind the setter: which ones come up depends on the passes)
    expect(pro.filter((x) => !one(x)).length).toBeGreaterThanOrEqual(3);
    const rec = quicks('rec', 2400);
    expect(rec.length).toBeGreaterThan(0);
    expect(rec.every(one)).toBe(true);
  }, 360_000);
});
