import { describe, expect, it } from 'vitest';
import { AI, COURT, type AiTuning } from '../src/config';
import type { HitterBrain } from '../src/ai/hitter';
import type { Match } from '../src/game/modes/match';
import { headlessGame } from './headlessGame';

/** a Club match between two AI teams for `secs`, every ball a setter may dump dumped (`share` 1) or none (0): each setter's second balls */
function secondBalls(share: number, secs: number) {
  const g = headlessGame('match', 'L', 7, { autoUser: true, level: 'club' });
  const match = g.mode as Match;
  for (const team of [match.home, match.away]) (team as unknown as { ai: AiTuning }).ai.dump = { ...AI.dump, share };
  const inside = match as unknown as { phase: string; reason: string };
  type Brains = Map<unknown, { hitter: HitterBrain | null }>;
  const out: { dump: boolean; front: boolean; off: number; y: number; hand?: string; shown?: string; over: boolean; jumped: number }[] = [];
  /** the hand as it was a tenth of a second before the touch, of each setter */
  const hands: (string | undefined)[][] = [[], []];
  let seen: unknown = null;
  for (let f = 0; f < secs * 60; f++) {
    g.frame();
    for (const [i, t] of [match.home, match.away].entries()) {
      hands[i].push(t.players.get('S')!.action?.oneHand);
      if (hands[i].length > 7) hands[i].shift();
    }
    const lt = g.sim.ball.lastTouch;
    if (!lt || lt === seen) continue;
    seen = lt;
    const team = lt.side === 1 ? match.home : match.away;
    if (lt.athlete !== team.players.get('S') || (lt.kind !== 'set' && lt.kind !== 'tip')) continue;
    const ball = g.sim.ball;
    const touch = {
      dump: lt.kind === 'tip',
      front: team.setterFront,
      off: ball.pos.z * lt.side,
      y: ball.pos.y,
      hand: lt.athlete!.action?.oneHand,
      shown: hands[lt.side === 1 ? 0 : 1][0],
      over: false,
      jumped: 0,
    };
    out.push(touch);
    if (!touch.dump) continue;
    // the pins on their way in, with their plant still to come
    const running = (['OH1', 'OPP'] as const)
      .map((s) => (team as unknown as { brains: Brains }).brains.get(team.players.get(s))!.hitter!)
      .filter((h) => h.phase === 'approach' && h.plan!.tPress > g.sim.simTime + AI.decoy.read);
    // it clears the tape, if no hand of theirs meets it first
    let z = ball.pos.z * lt.side;
    for (let i = 0; i < 60 && ball.lastTouch === lt && z > 0 && inside.phase === 'live'; i++) {
      g.frame();
      z = ball.pos.z * lt.side;
    }
    touch.over = z <= 0 || ball.lastTouch !== lt;
    const up = new Set<HitterBrain>();
    for (let i = 0; i < 60 && inside.phase === 'live'; i++) {
      for (const h of running) if (h.phase === 'air') up.add(h);
      g.frame();
    }
    touch.jumped = up.size;
  }
  return out;
}

describe("an AI setter's attack on two", () => {
  it(
    'only a front-row setter does it (FIVB 13.2.2), off a ball near the net, one hand over the tape, and it goes over',
    { timeout: 60000 },
    () => {
      const balls = secondBalls(1, 300);
      const dumps = balls.filter((b) => b.dump);
      expect(dumps.length).toBeGreaterThan(4);
      for (const d of dumps) {
        expect(d.front).toBe(true);
        expect(d.off).toBeLessThan(1.6);
        expect(d.over).toBe(true);
        if (d.hand === 'dump') expect(d.y).toBeGreaterThan(COURT.netHeightMen);
        // the one hand is seen going up for it, at a level whose setter does not jump-set too
        if (d.hand === 'dump') expect(d.shown).toBe('dump');
        // and a hitter on the way in pulls up: there is no ball to hit
        expect(d.jumped).toBe(0);
      }
      expect(dumps.filter((d) => d.hand === 'dump').length).toBeGreaterThan(dumps.length * 0.7);
      // and a setter at the net still sets the balls it can't dump
      expect(balls.some((b) => b.front && !b.dump)).toBe(true);
    },
  );
});

describe('an AI setter in the front row calls plays for the two at the net', () => {
  it('never one that needs the opposite at the net: the opposite is behind the 3 m line, on the D', () => {
    const g = headlessGame('match', 'L', 3, { autoUser: true, level: 'pro' });
    const match = g.mode as Match;
    const home = match.home;
    home.setterFront = true;
    const call = () => (home as unknown as { pickFit(): { name: string; calls: Record<string, string> } | null }).pickFit()!;
    const names = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const c = call();
      names.add(c.name);
      expect(c.calls.OPP).toBe('D');
    }
    expect(names.has('Tandem') && names.has('31 and 32')).toBe(true);
    expect(names.has('X') || names.has('Double quick')).toBe(false);
    home.setterFront = false;
    for (let i = 0; i < 80; i++) names.add(call().name);
    expect(names.has('X') && names.has('Double quick')).toBe(true);
  });
});
