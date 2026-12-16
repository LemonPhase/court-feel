import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import { stepFacing } from '../src/ai/brain';
import { wrapAngle, yawFromDir } from '../src/core/mathx';

const F = AI.footwork;
/** how far (rad) a facing is from the way of travel */
const off = (face: number, dx: number, dz: number) => Math.abs(wrapAngle(face - yawFromDir(dx, dz)));

describe('footwork: nobody runs backwards (AI.footwork)', () => {
  it('a move away from the ball it watches is a side step or a cross step: the hips at most `back` off the way', () => {
    // facing the net (-z) from our court, every way of going back and to the sides, a few metres
    for (let deg = -180; deg <= 180; deg += 15) {
      const dx = Math.sin((deg * Math.PI) / 180) * 3;
      const dz = Math.cos((deg * Math.PI) / 180) * 3;
      const face = stepFacing(AI.footwork, 0, dx, dz);
      expect(off(face, dx, dz), `${deg}°`).toBeLessThanOrEqual(F.back + 1e-9);
    }
  });

  it('a move the eyes already go with keeps its facing (forward, sideways, a little back)', () => {
    expect(stepFacing(AI.footwork, 0, 0, -3)).toBe(0);
    expect(stepFacing(AI.footwork, 0, 3, 0)).toBe(0);
    expect(stepFacing(AI.footwork, 0, -3, 0)).toBe(0);
  });

  it('the last half step settles square to what it watches: no turn on the spot as it arrives', () => {
    expect(stepFacing(AI.footwork, 0, 0, F.square)).toBe(0);
    // and over the step before that it comes round gradually
    const mid = stepFacing(AI.footwork, 0, 0, 1.5 * F.square);
    expect(Math.abs(mid)).toBeGreaterThan(0);
    expect(Math.abs(mid)).toBeLessThan(Math.abs(stepFacing(AI.footwork, 0, 0, 3)));
  });

  it('straight away from what it watches it keeps the side it has opened to, not flipping each step', () => {
    // a body already turned a little to its right (yaw < 0) opens to the right, and to the left the other way
    const right = stepFacing(AI.footwork, 0, 0, 3, 3, -0.2);
    const left = stepFacing(AI.footwork, 0, 0, 3, 3, 0.2);
    expect(Math.sign(right)).toBe(-1);
    expect(Math.sign(left)).toBe(1);
    // and once opened, a little the other way of the ball does not swing it round
    expect(Math.sign(stepFacing(AI.footwork, 0.1, 0, 3, 3, right))).toBe(-1);
  });
});
