import { describe, expect, it } from 'vitest';
import type { LevelId } from '../src/config';
import type { HitterBrain } from '../src/ai/hitter';
import type { Match } from '../src/game/modes/match';
import { headlessGame } from './headlessGame';

/**
 * A match between two AI teams for `secs`: each front-row pin who waited at the start of its run as
 * the set went up to somebody else off a good pass, whether it then made its approach, and whether it jumped at the end of it.
 */
function notSet(level: LevelId, secs: number): { ran: boolean; jumped: boolean }[] {
  const g = headlessGame('match', 'L', 7, { autoUser: true, level });
  const match = g.mode as Match;
  const waited: { brain: HitterBrain; plan: unknown; ran: boolean; jumped: boolean; until: number }[] = [];
  let seen: unknown = null;
  for (let f = 0; f < secs * 60; f++) {
    const lt = g.sim.ball.lastTouch;
    if (lt && lt !== seen && lt.kind === 'set') {
      const team = lt.side === 1 ? match.home : match.away;
      const brains = (team as unknown as { brains: Map<unknown, { hitter: HitterBrain; job: string }> }).brains;
      if (team.read?.call === 'in' || team.read?.call === 'semi')
        for (const slot of ['OH1', 'OPP'] as const) {
          const a = team.players.get(slot)!;
          const b = brains.get(a)!;
          if (a === team.setFor || (slot === 'OPP' && team.setterFront) || b.job !== 'attack') continue;
          const s = b.hitter.start;
          if (Math.hypot(a.pos.x - s.x, a.pos.z - s.z) <= 1)
            waited.push({ brain: b.hitter, plan: null, ran: false, jumped: false, until: g.sim.simTime + 1.5 });
        }
    }
    seen = lt;
    g.frame();
    for (const w of waited) {
      if (!w.ran && w.until > g.sim.simTime && w.brain.phase === 'approach') {
        w.ran = true;
        w.plan = w.brain.plan;
      }
      if (w.plan && w.brain.plan === w.plan && w.brain.phase === 'air') w.jumped = true;
    }
  }
  return waited;
}

describe('the hitters who are not set', () => {
  it.each([
    ['rec', 0.4],
    ['club', 0.6],
  ] as const)(
    'at %s they run in all the same off a good pass: they do not stand at the start of their run and turn back to block',
    (level, most) => {
      const all = notSet(level, 240);
      const ran = all.filter((w) => w.ran);
      expect(all.length).toBeGreaterThan(8);
      expect(ran.length / all.length).toBeGreaterThan(most);
      // (and pull up, the ball hit by then or not: 15 of 78 jumped for a ball that was gone)
      expect(ran.filter((w) => w.jumped).length).toBe(0);
    },
    60_000,
  );
});
