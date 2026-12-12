import { CHARACTER } from '../config';
import { lerp, smoothstep } from '../core/mathx';
import type { Athlete } from '../game/athlete';
import { shoulderLean } from '../game/blockHands';
import { dimsFor } from '../game/proportions';

/**
 * How the body folds in a block (`CHARACTER.blockForm`): a "<" seen from the side, its point the hips.
 * The hands and the shoulders are the simulation's (src/game/blockHands.ts). The hips go back from
 * there, the trunk leans as far as that takes, and the legs swing in toward the net against it.
 */
export interface BlockForm {
  /** the hips, back from the feet's line and up (m) */
  back: number;
  up: number;
  /** the trunk's lean over the net, and the legs' swing in toward it (rad) */
  lean: number;
  legs: number;
}

/** the fold of a blocker `press` (0 to 1) into its press and `push` into its push: it folds on as the hands go through the ball */
export function blockForm(a: Athlete, press: number, push: number): BlockForm {
  const F = CHARACTER.blockForm;
  const d = dimsFor(a.height);
  const trunk = d.spineY + d.spineLen + d.clavY;
  const fold = press * lerp(F.held, 1, push) * lerp(1, F.running, smoothstep(F.run[0], F.run[1], Math.abs(a.vel.x)));
  const back = F.back * fold;
  const lean = Math.asin(Math.min(1, (shoulderLean(a, press) + back) / trunk));
  return { back, up: Math.max(0, trunk * (1 - Math.cos(lean)) - F.shrug * press), lean, legs: F.legs * fold };
}
