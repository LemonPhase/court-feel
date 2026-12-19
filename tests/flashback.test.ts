import { describe, expect, it } from 'vitest';
import { MINI_RALLY, type Settings } from '../src/config';
import { Flashback } from '../src/game/flashback';
import type { MiniRally } from '../src/game/modes/miniRally';
import { Snapshot } from '../src/game/snapshot';
import { headlessGame } from './headlessGame';

const { back, every, tape } = MINI_RALLY.flashback;
type Rally = ReturnType<typeof headlessGame>;

/** Z, for one frame */
const pressZ = (game: Rally) => game.frame({ ...game.seat.intent, keys: ['KeyZ'] });
/** where everything is, and the score */
const where = (game: Rally) => {
  const m = game.mode as MiniRally;
  const b = game.sim.ball.pos;
  return (
    game.sim.athletes.map((a) => `${a.pos.x.toFixed(6)},${a.pos.z.toFixed(6)}`).join(' ') +
    ` ball ${b.x.toFixed(6)},${b.y.toFixed(6)},${b.z.toFixed(6)} · ${m.scoreHome}:${m.scoreAway}`
  );
};

describe('a flashback goes 5 s back and no further (#62)', () => {
  const play = (f: Flashback, from: number, to: number) => {
    for (let t = from; t <= to + 1e-9; t += 1 / 120) f.keep(t, () => Snapshot.take([{}]));
  };

  it('a flat 5 s, whatever happened in them', () => {
    const f = new Flashback();
    play(f, 0, 30);
    const { ago } = f.take(30)!;
    expect(ago).toBeLessThan(back + 0.001);
    expect(ago).toBeGreaterThan(back - every - 0.01);
    expect(f.used).toBe(1);
  });

  it('asked again and again it never digs deeper: the moment it landed on is the furthest back there is', () => {
    const f = new Flashback();
    play(f, 0, 30);
    const landed = 30 - f.take(30)!.ago;
    expect(f.take(landed)).toBe(null);
    expect(f.used).toBe(1);
    play(f, landed, landed + 2);
    expect(landed + 2 - f.take(landed + 2)!.ago).toBeCloseTo(landed, 6);
    // (once 5 s are played again it moves on with the play)
    play(f, landed, landed + 8);
    expect(f.take(landed + 8)!.ago).toBeLessThan(back + 0.001);
  });

  it('with less than 5 s behind you it goes to the start', () => {
    const f = new Flashback();
    play(f, 10, 12);
    expect(f.take(12)!.ago).toBeCloseTo(2, 6);
  });
});

describe('a flashback in the Mini Rally (#62)', () => {
  it('Z at any moment: a rally, a dead ball, before a serve. 5 s back, everyone where they were, and it plays on the same', () => {
    const game = headlessGame('rally', 'OH', 3);
    const mode = game.mode as MiniRally;
    const phase = () => (mode as unknown as { phase: string }).phase;
    // every step of the simulation: where everyone is, against the first time that moment was played
    const at = new Map<string, string>();
    let same = 0;
    const step = mode.step.bind(mode);
    mode.step = (dt) => {
      step(dt);
      const key = game.sim.simTime.toFixed(4);
      const now = where(game);
      const was = at.get(key);
      if (was !== undefined) {
        expect(now).toBe(was);
        same++;
      }
      at.set(key, now);
    };
    const seen = new Set<string>();
    let taken = 0;
    for (let f = 0; f < 60 * 180 && seen.size < 4; f++) {
      game.frame();
      // (once in each phase, part-way through it, with 5 s and more played since the last time)
      if (seen.has(phase()) || f % 37 || game.sim.simTime < 8 * (taken + 1)) continue;
      seen.add(phase());
      const t = game.sim.simTime;
      pressZ(game);
      expect(game.said).toContain(`flashback taken ${++taken}`);
      expect(t - game.sim.simTime).toBeGreaterThan(back - every - 0.05);
      expect(t - game.sim.simTime).toBeLessThan(back + 0.001);
      // the moment it landed on, and every step from there to where Z was pressed
      same = 0;
      while (game.sim.simTime < t) game.frame();
      expect(same).toBeGreaterThan(500);
    }
    expect([...seen].sort()).toEqual(['dead', 'live', 'prepare', 'serve']);
  }, 120_000);

  it('a point lost in those 5 s is taken back with them', () => {
    const game = headlessGame('rally', 'OH', 3);
    const mode = game.mode as MiniRally;
    for (let f = 0; f < 60 * 90 && mode.scoreHome + mode.scoreAway === 0; f++) game.frame();
    expect(mode.scoreHome + mode.scoreAway).toBe(1);
    for (let f = 0; f < 60; f++) game.frame();
    pressZ(game);
    expect([mode.scoreHome, mode.scoreAway]).toEqual([0, 0]);
    expect(game.sim.ballLive).toBe(true);
  }, 60_000);

  it('the slider goes to any moment of the last 10 s, and an earlier one after that: each plays on the same', () => {
    const game = headlessGame('rally', 'OH', 3);
    const mode = game.mode as MiniRally;
    const at = new Map<string, string>();
    const step = mode.step.bind(mode);
    let same = 0;
    mode.step = (dt) => {
      step(dt);
      const key = game.sim.simTime.toFixed(4);
      const was = at.get(key);
      if (was !== undefined) {
        expect(where(game)).toBe(was);
        same++;
      }
      at.set(key, where(game));
    };
    for (let f = 0; f < 60 * 25; f++) game.frame();
    const now = game.sim.simTime;
    const moments = mode.tapeMoments();
    expect(now - moments[0]).toBeGreaterThan(tape - every - 0.01);
    expect(now - moments[0]).toBeLessThan(tape + 0.001);
    // 3 s back, then (picked too late) 4 s further, then forward again to one played since
    for (const ago of [3, 7, 6]) {
      const to = mode.tapeMoments().reduce((b, m) => (Math.abs(m - (now - ago)) < Math.abs(b - (now - ago)) ? m : b));
      mode.rewindTo(to);
      game.frame();
      expect(game.sim.simTime - to).toBeLessThan(0.05);
      same = 0;
      for (let f = 0; f < 60 * 1.5; f++) game.frame();
      expect(same).toBeGreaterThan(150);
    }
    expect(game.said).toContain('flashback taken 3');
  }, 60_000);

  it('Z after the slider goes back to the moment you picked, not past it', () => {
    const game = headlessGame('rally', 'OH', 3);
    const mode = game.mode as MiniRally;
    for (let f = 0; f < 60 * 25; f++) game.frame();
    const to = mode.tapeMoments()[12];
    mode.rewindTo(to);
    for (let f = 0; f < 60 * 2; f++) game.frame();
    pressZ(game);
    expect(game.sim.simTime - to).toBeGreaterThanOrEqual(0);
    expect(game.sim.simTime - to).toBeLessThan(0.05);
  }, 60_000);

  it('a button down at that moment and up now is let go: your hands do not stay up in a block', () => {
    const game = headlessGame('rally', 'OH', 3);
    const me = game.seat.athlete;
    for (let f = 0; f < 60 * 6; f++) game.frame();
    const idle = { ...game.seat.intent, pressed: [], released: [], held: [], keys: [] };
    game.frame({ ...idle, pressed: ['block'], held: ['block', 'set'] });
    expect(me.action?.kind).toBe('block');
    // (held for as long as a flashback goes back, then let go)
    for (let f = 0; f < 60 * (back + 1); f++) game.frame({ ...idle, held: ['block', 'set'] });
    game.frame({ ...idle, released: ['block'] });
    game.frame({ ...idle, keys: ['KeyZ'] });
    expect(me.action?.kind).toBe('block');
    game.frame(idle);
    expect(me.action?.held ?? false).toBe(false);
  });
});

describe('the tip after your own mistake (#62)', () => {
  /** ten minutes standing still: every set to you drops, and your team-mates' errors and their blocks end the other rallies */
  function losses(tip: boolean) {
    const game = headlessGame('rally', 'OPP', 5);
    (game.host.settings as Settings).flashbackTip = tip;
    const mode = game.mode as MiniRally;
    const me = game.seat.athlete;
    const lost = { yours: 0, tipYours: 0, other: 0, tipOther: 0 };
    let [away, home, said, yourBall] = [0, 0, game.said.length, false];
    for (let f = 0; f < 60 * 600; f++) {
      // (whether the ball was yours, as the rally stood before its last step)
      if (game.sim.ballLive) yourBall = mode.userBall();
      game.frame();
      if (mode.scoreAway === away && mode.scoreHome === home) continue;
      const won = mode.scoreHome !== home;
      [away, home] = [mode.scoreAway, mode.scoreHome];
      const tipped = game.said.slice(said).includes('flashback tip');
      said = game.said.length;
      // yours: a ball that was yours to play (a set to you, a serve or an attack at you) dropped. Not
      // yours: a point won, a team-mate's touch the last (out, in the net, a shank) or their block (a stuff)
      const lt = game.sim.ball.lastTouch!;
      const stuffed = lt.side === -1 && lt.kind === 'block';
      const yours = !won && !stuffed && (lt.athlete === me || yourBall);
      if (yours) {
        lost.yours++;
        if (tipped) lost.tipYours++;
      } else {
        lost.other++;
        if (tipped) lost.tipOther++;
      }
    }
    return lost;
  }

  it("comes up every time a ball of yours lost the point, never on a team-mate's error, their block or a point you won", () => {
    const lost = losses(true);
    expect(lost.yours).toBeGreaterThan(0);
    expect(lost.tipYours).toBe(lost.yours);
    expect(lost.other).toBeGreaterThan(3);
    expect(lost.tipOther).toBe(0);
  }, 300_000);

  it('switched off in Settings it never comes up', () => {
    const lost = losses(false);
    expect(lost.yours).toBeGreaterThan(0);
    expect(lost.tipYours + lost.tipOther).toBe(0);
  }, 300_000);
});
