import { describe, expect, it } from 'vitest';
import type { PositionId } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import type { ModeId } from '../src/game/modes/mode';
import { headlessGame } from './headlessGame';

// A first ball that crosses the net outside the antennae stays in play until the judge calls it: where
// it lands, as it comes over their court, or when it comes back between the antennae (FIVB 2025-2028,
// 8.4.4, 10.1.2; tests/judge.test.ts). The drills have to wait for that call, and a ball the drill
// throws away (N, a new feed) takes its crossing with it. An attack off a set, or a serve, is out the
// moment it crosses outside an antenna (10.1.2.3, 12.6.2.2): nobody digs, passes or tools it after.

type Game = ReturnType<typeof headlessGame>;

/**
 * A ball of the home team sent over the net 2 m outside the right antenna, played over the net: the
 * team's touches before it (`before`, each armed as the game arms a clean touch) count its hits.
 */
function sendWide(game: Game, kind: 'spike' | 'serve', by: Athlete, before: ('set' | 'pass')[] = []): void {
  const { sim } = game;
  sim.ball.launch({ x: 6.5, y: 3.0, z: 1.2 }, { x: 0.3, y: 1.5, z: -7 }, undefined, 0, sim.simTime);
  for (const k of before) {
    sim.ball.lastTouch = { athlete: by, kind: k, t: sim.simTime, side: 1 };
    sim.judge.arm(sim.ball);
  }
  sim.ball.lastTouch = { athlete: by, kind, t: sim.simTime, side: 1 };
  sim.judge.arm(sim.ball);
  for (let i = 0; i < 120 && sim.ball.pos.z > -0.5 && sim.judge.armed; i++) sim.step(1 / 120);
}

/** play frames until the drill is in `phase` */
function until(game: Game, phase: string, frames = 900): void {
  for (let f = 0; f < frames && (game.mode as any).phase !== phase; f++) game.frame();
  expect((game.mode as any).phase).toBe(phase);
}

function start(id: ModeId, pos: PositionId): Game {
  return headlessGame(id, pos, 7);
}

const banners = (game: Game) => game.said.filter((s) => s.startsWith('banner '));

describe('the drills wait for the judge on a ball out wide', () => {
  it('Free Play: N on a ball out wide throws its crossing away with it, so the next feed is judged on its own', () => {
    const game = start('free', 'OH');
    const { sim } = game;
    sendWide(game, 'spike', game.seat.athlete);
    expect(sim.judge.outWide).toBe(1);
    game.mode.restartRep();
    // the machine feeds again
    let fed = false;
    for (let f = 0; f < 600 && !fed; f++) {
      game.frame();
      fed = sim.ball.active;
    }
    expect(fed).toBe(true);
    expect(sim.judge.armed).toBe(true);
    expect(sim.judge.outWide).toBeNull();
  });

  it('Setter Drill: your hitter’s attack that went round the antenna is OUT (ANTENNA) as it crosses, never DUG', () => {
    const game = start('setter', 'S');
    const { mode } = game;
    const me = game.seat.athlete;
    until(game, 'live');
    mode.onContact({ athlete: me, kind: 'set', grade: 'Good', speed: 6 } as any);
    mode.onContact({ athlete: me, kind: 'spike', grade: 'Good', speed: 20 } as any);
    sendWide(game, 'spike', me, ['set']);
    expect(game.sim.judge.armed).toBe(false);
    expect((mode as any).phase).toBe('result');
    const said = banners(game).join(' | ');
    expect(said).toContain('OUT (ANTENNA)');
    expect(said).not.toContain('DUG');
  });

  it('Serve Drill: a serve that crosses outside the antenna is OUT at the net, before they can pass it', () => {
    const game = start('serve', 'OH');
    const { mode } = game;
    (mode as any).toPhase('flight');
    sendWide(game, 'serve', game.seat.athlete);
    expect(game.sim.judge.armed).toBe(false);
    expect((mode as any).phase).toBe('result');
    expect(banners(game).at(-1)).toBe('banner OUT · 0 bad');
  });

  it('Spike Drill: a spike off the set that crosses outside the antenna is OUT (ANTENNA) there, before their block can tool it', () => {
    const game = start('spike', 'OH');
    const { mode } = game;
    const me = game.seat.athlete;
    (mode as any).setBlock(1);
    until(game, 'live');
    mode.onContact({ athlete: me, kind: 'spike', grade: 'Good', speed: 20 } as any);
    sendWide(game, 'spike', me, ['set']);
    expect(game.sim.judge.armed).toBe(false);
    expect((mode as any).phase).toBe('result');
    const said = banners(game).at(-1)!;
    expect(said).toContain('OUT (ANTENNA)');
    expect(said).not.toContain('TOOLED');
  });
});
