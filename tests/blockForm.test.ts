import { describe, expect, it } from 'vitest';
import { blockForm } from '../src/character/blockForm';
import { CHARACTER } from '../src/config';
import { Athlete } from '../src/game/athlete';

const F = CHARACTER.blockForm;

/** a middle blocker in the air, its feet `z` metres off the net, moving along it at `vx` */
function blocker(z = 0.45, vx = 0): Athlete {
  const a = new Athlete('MB', 1);
  a.place(0, z, 0);
  a.vel.x = vx;
  return a;
}

describe('how the body folds in a block', () => {
  it('pressing, the chest goes over the net and the hips go back', () => {
    const f = blockForm(blocker(), 1, 1);
    expect(f.back).toBeCloseTo(F.back, 6);
    expect(f.lean).toBeGreaterThan(0.6);
    expect(f.legs).toBeCloseTo(F.legs, 6);
  });

  it('right at the net the chest has less room and leans less; the hips go no further back', () => {
    const f = blockForm(blocker(0.25), 1, 1);
    expect(f.lean).toBeLessThan(blockForm(blocker(), 1, 1).lean - 0.2);
    expect(f.back).toBeCloseTo(F.back, 6);
  });

  it('running along the net the upper body still reaches; the hips and the legs hardly fold', () => {
    for (const vx of [-F.run[1], F.run[1]]) {
      const f = blockForm(blocker(0.45, vx), 1, 1);
      expect(f.lean).toBeGreaterThan(0.45);
      expect(f.back).toBeCloseTo(F.back * F.running, 6);
      expect(f.legs).toBeCloseTo(F.legs * F.running, 6);
    }
  });

  it('it folds on as the hands push: the hips and the legs are not all the way there before the ball is', () => {
    const [held, pushed] = [blockForm(blocker(), 1, 0), blockForm(blocker(), 1, 1)];
    expect(pushed.back).toBeGreaterThan(held.back * 1.2);
    expect(pushed.legs).toBeGreaterThan(held.legs * 1.2);
    expect(pushed.lean).toBeGreaterThan(held.lean);
  });

  it('no press, no fold', () => {
    expect(blockForm(blocker(), 0, 0)).toEqual({ back: 0, up: 0, lean: 0, legs: 0 });
  });
});
