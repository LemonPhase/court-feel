import { describe, expect, it } from 'vitest';
import { backTo, type RallyTouch } from '../src/game/flashback';
import type { MiniRally } from '../src/game/modes/miniRally';
import { headlessGame } from './headlessGame';

/** a rally's touches, oldest first: `H` ours, `A` theirs, then the kind (`HS` our set) */
const rally = (s: string): RallyTouch[] =>
  s.split(' ').map((t) => ({
    side: t[0] === 'H' ? 1 : -1,
    kind: ({ V: 'serve', P: 'pass', D: 'dig', S: 'set', K: 'spike', T: 'tip', B: 'block', F: 'free' } as const)[t[1] as 'V'],
  }));

describe('take that ball again goes back to the start of that play (#62)', () => {
  it('a serve at you: the serve', () => {
    expect(backTo(rally('AV'), true)).toBe(0);
  });

  it('their attack at you: their set, so you read the hitter', () => {
    expect(backTo(rally('HV AP AS AK'), true)).toBe(2);
    expect(backTo(rally('HV AP AS AT'), true)).toBe(2);
  });

  it('their free ball at you: the free ball', () => {
    expect(backTo(rally('HV AP AF'), true)).toBe(2);
  });

  it('a ball you set or attack: our first touch, so the call and your whole run come again', () => {
    expect(backTo(rally('AV HP HS HK'), false)).toBe(1);
    // (a long rally: the last time the ball came over)
    expect(backTo(rally('AV HP HS HK AD AS AK HD HS HK'), false)).toBe(7);
  });

  it('a ball that came off their block to you: their block', () => {
    expect(backTo(rally('AV HP HS HK AB'), true)).toBe(4);
  });
});

/**
 * A Mini Rally where you (an outside) never touch the ball, until the first serve that is yours
 * drops: their point, on your mistake. The frames up to that serve, and the game.
 */
function serveDropsOnYou() {
  for (let seed = 1; seed < 40; seed++) {
    const game = headlessGame('rally', 'OH', seed);
    const mode = game.mode as MiniRally;
    for (let f = 0; f < 60 * 30; f++) {
      game.frame();
      if (mode.scoreAway + mode.scoreHome > 0) break;
    }
    if (mode.scoreAway === 1 && game.said.includes('flashback offer 0')) return { game, mode };
  }
  throw new Error('no serve dropped on you');
}

describe('take that ball again in the Mini Rally (#62)', () => {
  it('a serve that was yours drops: the banner offers it; Z takes the point back and the same serve comes again', () => {
    const { game, mode } = serveDropsOnYou();
    expect(mode.takeAgainOffered()).toBe(true);
    const serve = game.touches.filter((t) => t.includes(' serve ')).pop()!;
    const landed = game.outcomes[game.outcomes.length - 1];
    game.frame({ ...game.seat.intent, keys: ['KeyZ'] });
    // the point is taken back, the count counts up, and the serve is in the air again
    expect([mode.scoreHome, mode.scoreAway]).toEqual([0, 0]);
    expect(game.said).toContain('flashback taken 1');
    expect(mode.takeAgainOffered()).toBe(false);
    expect(game.sim.ballLive).toBe(true);
    // you do nothing different: the same serve lands in the same place at the same moment
    const before = game.outcomes.length;
    for (let f = 0; f < 60 * 10 && game.outcomes.length === before; f++) game.frame();
    expect(game.outcomes[game.outcomes.length - 1]).toBe(landed);
    expect(game.touches.filter((t) => t === serve).length).toBe(1);
    // offered again, as often as you like
    expect(mode.scoreAway).toBe(1);
    expect(mode.takeAgainOffered()).toBe(true);
    game.frame({ ...game.seat.intent, keys: ['KeyZ'] });
    expect(game.said).toContain('flashback taken 2');
  }, 120_000);

  it("a point lost on a team-mate's error or on their block is never offered; one lost on your ball always is", () => {
    // (you stand still all along: every set to you drops, and your team-mates' errors and their
    // blocks end the other rallies)
    const game = headlessGame('rally', 'OPP', 5);
    const mode = game.mode as MiniRally;
    const me = game.seat.athlete;
    const lost = { yours: 0, offeredYours: 0, theirs: 0, offeredTheirs: 0 };
    let away = 0;
    let said = game.said.length;
    let yourBall = false;
    for (let f = 0; f < 60 * 600; f++) {
      // (whether the ball was yours, as the rally stood before its last step)
      if (game.sim.ballLive) yourBall = mode.userBall();
      game.frame();
      if (mode.scoreAway === away) continue;
      away = mode.scoreAway;
      const offered = game.said.slice(said).some((x) => x.startsWith('flashback offer'));
      said = game.said.length;
      // yours: a ball that was yours to play (a set to you, a serve or an attack at you) dropped. Not
      // yours: a team-mate's touch the last (out, in the net, a shank) or their block the last (a stuff)
      const lt = game.sim.ball.lastTouch!;
      const stuffed = lt.side === -1 && lt.kind === 'block';
      const yours = !stuffed && (lt.athlete === me || yourBall);
      if (yours) {
        lost.yours++;
        if (offered) lost.offeredYours++;
      } else {
        lost.theirs++;
        if (offered) lost.offeredTheirs++;
      }
    }
    expect(lost.theirs).toBeGreaterThan(3);
    expect(lost.offeredTheirs).toBe(0);
    expect(lost.yours).toBeGreaterThan(0);
    expect(lost.offeredYours).toBe(lost.yours);
  }, 300_000);

  it('a point you win is never offered, and an offer passes with its banner', () => {
    const { game, mode } = serveDropsOnYou();
    let ours = 0;
    let said = game.said.length;
    let score = mode.scoreHome + mode.scoreAway;
    for (let f = 0; f < 60 * 240 && ours < 3; f++) {
      game.frame();
      if (mode.scoreHome + mode.scoreAway === score) continue;
      score = mode.scoreHome + mode.scoreAway;
      const won = game.said.slice(said).some((x) => x.startsWith('banner POINT YOU'));
      const offered = game.said.slice(said).some((x) => x.startsWith('flashback offer'));
      said = game.said.length;
      if (won) {
        ours++;
        expect(offered).toBe(false);
      }
    }
    expect(ours).toBeGreaterThan(0);
    // once the next serve is set up nothing is on offer
    expect(mode.takeAgainOffered()).toBe(false);
  }, 120_000);
});
