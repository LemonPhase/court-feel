import { expect, it } from 'vitest';
import { Game } from '../src/app/game';
import { snapshotGame } from '../src/app/gameSnapshot';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { Athlete } from '../src/game/athlete';

// Your player has two bodies, the one others see and the one you see from inside (`Game.swapBodies`), and one pair of
// feet to hear. A flashback puts both bodies back, not which of them is on screen: going back past a V, your steps
// were heard twice, or never again.

/** the part of a game that keeps your two bodies, without a page */
function bodies() {
  const me = new Athlete('OH', 1);
  let heard = 0;
  const g = Object.assign(Object.create(Game.prototype), {
    sim: { me },
    scene: { add: () => {}, remove: () => {} },
    fx: { replay: { swapView: () => {} } },
    events: { emit: () => heard++ },
    views: new Map<Athlete, AthleteView>(),
    offScreen: null,
    eyes: false,
  });
  const first = new AthleteView(me, makeKit(0, false, 1));
  g.views.set(me, first);
  g.hearSteps(first);
  return {
    /** V */
    swap: () => g.swapBodies(g.views.get(me)),
    save: () => snapshotGame([...g.views.values(), ...(g.offScreen ? [g.offScreen] : [])], [g, me]),
    /** both bodies put a foot down: how many of them are heard */
    step(): number {
      heard = 0;
      for (const v of [g.views.get(me), g.offScreen]) v?.onFootstep?.(me, 2);
      return heard;
    },
  };
}

it('your steps are heard once, whichever way you look, and after a flashback to before you turned the camera', () => {
  for (const turnsBefore of [0, 1, 2]) {
    const b = bodies();
    for (let i = 0; i < turnsBefore; i++) b.swap();
    const then = b.save();
    b.swap();
    then.restore();
    for (let i = 0; i < 3; i++) {
      expect(b.step(), `${turnsBefore} turns before, ${i} after`).toBe(1);
      b.swap();
    }
  }
});
