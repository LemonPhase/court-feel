import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import type { ContactEvent } from '../src/game/contact';
import { headlessGame } from './headlessGame';

// Tips as the AI plays them in rallies: how long each is in the air, from the hand to the floor if nobody touches it.
describe('AI tips in rallies (Mini Rally, Pro)', () => {
  const tips: number[] = [];
  // (one or two in four minutes: rallies until there are enough of them)
  for (let seed = 1; tips.length < 8 && seed <= 20; seed++) {
    let tipped: ContactEvent | null = null;
    const g = headlessGame('rally', 'OPP', seed, {
      level: 'pro',
      autoUser: true,
      watch: {
        contact: (e) => {
          if (e.kind === 'tip' && e.shot === 'tip' && !e.athlete.isUser) tipped = e;
        },
      },
    });
    const { sim } = g;
    while (sim.simTime < 240) {
      g.frame(undefined, () => {
        // (one met low is all that hitter could do with the ball: it may float)
        const low = tipped && tipped.point.y < sim.env.netTop + AI.softShot.low;
        const { landT } = sim.ball.ensurePrediction(sim.env);
        if (tipped && !low && landT > 0) tips.push(landT - sim.simTime);
        tipped = null;
      });
    }
  }

  it('none of them hangs for the defence like a free ball', () => {
    expect(tips.length).toBeGreaterThanOrEqual(8);
    // (`AI.softShot.lob`, and a little for a block that is still on its way up when the hitter decides; 1.17 s was the average before)
    expect(Math.max(...tips), tips.map((t) => t.toFixed(2)).join(' ')).toBeLessThan(AI.softShot.lob + 0.15);
  });
});
