import { CHARACTER } from '../config';
import { lerp, smooth01 } from '../core/mathx';
import type { NetFeet, StepRole } from '../game/netSteps';

/**
 * How a blocker's footwork along the net looks (issue #208, `CHARACTER.netStep`): what the
 * simulation's feet (`NetFeet`: where each foot is along the net, which is in the air and how far
 * through its step) do not say. Pure, for the view (athleteView.ts) and the tests.
 */

const N = CHARACTER.netStep;

/** the way the body goes along the net: to its own right (+1) or its left (-1) */
export function netLat(f: NetFeet, side: 1 | -1): number {
  return f.dir * side;
}

/**
 * How far (rad) the hips are turned, as the drawn hips' own turn (+ is to the body's left): open
 * toward where it goes from the cross-step's first step, through the crossover, half square on a
 * round step (it may cross again: a run goes on), square on the plant and standing; open further on
 * a run; square in a slide.
 */
export function netHips(f: NetFeet, side: 1 | -1): number {
  if (!f.on) return 0;
  let open = 0;
  const kind = f.stepping;
  if (kind === 'run') open = N.hips.run;
  else if (kind === 'cross') {
    const step = f.swing !== 0 ? f.role : null;
    if (step === 'open') open = N.hips.cross * smooth01(f.u);
    else if (step === 'round') open = N.hips.cross * (1 - N.square * smooth01(f.u));
    else if (step === 'cross' || f.crossed) open = N.hips.cross;
    else if (!step && (f.last === 'open' || f.last === 'round')) open = N.hips.cross * (f.last === 'round' ? 1 - N.square : 1);
  }
  return open === 0 ? 0 : -netLat(f, side) * open;
}

/** the share of the hips' turn the shoulders take: square to the net but in a run (and never the player's: their eyes ride on them) */
export function netShoulders(f: NetFeet, user: boolean): number {
  return f.on && f.stepping === 'run' && !user ? N.shoulders : 0;
}

/** how high (body heights) a foot in a step of `role` is at `u` (0..1) through it */
export function stepLift(role: StepRole, u: number): number {
  return N.lift[role] * Math.sin(Math.PI * u);
}

/**
 * Where a foot in a step of `role` is toward the net (body heights, + toward it) at `u`, from `from`
 * where it lifted: the crossover goes in front and lands there; the lead foot coming round goes
 * behind the crossed leg; any other step lands level with the body.
 */
export function stepFront(role: StepRole, u: number, from: number): number {
  const e = smooth01(u);
  if (role === 'cross') return lerp(from, N.front, e);
  return lerp(from, 0, e) - (role === 'round' ? N.behind * Math.sin(Math.PI * u) : 0);
}

/** the foot that crossed over and stands in front while the legs are crossed: the trail foot of the move (-1 left, 1 right) */
export function crossedFoot(f: NetFeet, side: 1 | -1): -1 | 1 {
  return netLat(f, side) > 0 ? -1 : 1;
}

/**
 * A block jump that drifts lands on the lead foot first (`CHARACTER.netStep.land`): how far into
 * that (0, two feet, to 1), at `drift` m/s along the net.
 */
export function leadLanding(drift: number): number {
  return smooth01((Math.abs(drift) - N.land.from) / (N.land.to - N.land.from));
}
