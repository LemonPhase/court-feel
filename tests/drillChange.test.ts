import { describe, expect, it } from 'vitest';
import { headlessGame } from './headlessGame';
import type { Settings } from '../src/config';

/**
 * Leaving a drill: what it put on the HUD goes with it. Only the Spike Drill and the Mini Rally draw
 * the timing rings, so a drill left while they close (for the Block Drill, or the menu) left them
 * on screen, frozen at that size (MatusGib, 2026-12-12, in first person).
 */
describe('leaving a drill while the timing rings close', () => {
  for (const id of ['spike', 'rally'] as const)
    it(`${id === 'spike' ? 'the Spike Drill' : 'the Mini Rally'} takes its rings off the HUD as it is left`, () => {
      const game = headlessGame(id, 'OH', 1);
      (game.host.settings as Settings).approachAssist = 1;
      const closing = () => game.rings.run !== null || game.rings.jump !== null;
      for (let f = 0; f < 60 * 60 && !closing(); f++) game.frame();
      expect(closing(), 'the rings came up').toBe(true);
      game.mode.teardown();
      expect(game.rings).toEqual({ run: null, jump: null });
    });
});
