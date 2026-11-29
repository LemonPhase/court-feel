import { describe, expect, it } from 'vitest';
import { SIM } from '../../../src/config';
import type { ModeId } from '../../../src/game/modes/mode';
import { headlessGame } from '../../../tests/headlessGame';

// What one 120 Hz step of the real simulation costs in Node, drill by drill. The seat's hands do
// nothing, so in the rally the home side loses the ball at the player's touch and the next serve
// follows: twelve athletes, eleven brains, the ball and the judge are all stepped every tick.

const STEP = 1 / SIM.hz;
const DRILLS: [ModeId, 'S' | 'OH' | 'MB' | 'L'][] = [
  ['rally', 'S'],
  ['rally', 'OH'],
  ['spike', 'OH'],
  ['receive', 'L'],
  ['serve', 'OH'],
];

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

describe('the cost of one step', () => {
  for (const [id, pos] of DRILLS) {
    it(`${id} as ${pos}`, () => {
      const game = headlessGame(id, pos);
      // warm up: let the engine compile the hot paths before anything is timed
      for (let f = 0; f < 60 * 20; f++) game.frame();
      const seconds = 120;
      const each: number[] = [];
      const t0 = performance.now();
      for (let f = 0; f < 60 * seconds; f++) {
        game.seat.frame(1 / 60);
        for (let i = 0; i < 2; i++) {
          const a = performance.now();
          game.sim.step(STEP);
          each.push(performance.now() - a);
        }
        game.mode.frame(1 / 60);
      }
      const wall = performance.now() - t0;
      each.sort((x, y) => x - y);
      const mean = each.reduce((s, x) => s + x, 0) / each.length;
      const line = [
        `${id}/${pos}`,
        `athletes ${game.sim.athletes.length}`,
        `touches ${game.touches.length}`,
        `mean ${(mean * 1000).toFixed(1)} us`,
        `p50 ${(percentile(each, 0.5) * 1000).toFixed(1)} us`,
        `p99 ${(percentile(each, 0.99) * 1000).toFixed(1)} us`,
        `max ${(percentile(each, 1) * 1000).toFixed(0)} us`,
        `realtime x${((seconds * 1000) / wall).toFixed(0)}`,
      ].join(' | ');
      console.log(line);
      expect(each.length).toBe(seconds * SIM.hz);
    });
  }
});
