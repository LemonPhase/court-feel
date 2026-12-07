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
 * toward where it goes from a cross-step's first step (side-on in the approach, from its jab), through
 * the crossovers, `square` of the way back on a round step (the brake step: it may cross again, a run
 * goes on), square on the plant (the view eases it there) and standing; square in a slide.
 */
export function netHips(f: NetFeet, side: 1 | -1): number {
  if (!f.on) return 0;
  const kind = f.stepping;
  if (kind !== 'cross' && kind !== 'approach') return 0;
  const full = kind === 'approach' ? N.hips.approach : N.hips.cross;
  const step = f.swing !== 0 ? f.role : null;
  let open = 0;
  if (step === 'open') open = full * smooth01(f.u);
  else if (step === 'round') open = full * (1 - N.square * smooth01(f.u));
  else if (step === 'cross' || f.crossed) open = full;
  else if (!step && (f.last === 'open' || f.last === 'round')) open = full * (f.last === 'round' ? 1 - N.square : 1);
  return open === 0 ? 0 : -netLat(f, side) * open;
}

/** the share of the hips' turn the shoulders take: square to the net but in the approach, side-on (and never the player's: their eyes ride on them) */
export function netShoulders(f: NetFeet, user: boolean): number {
  return f.on && f.stepping === 'approach' && !user ? N.shoulders : 0;
}

/** the approach's running steps: its jab, its strides and its brake step (a slide's two are a slide's whatever) */
const runs = (role: StepRole, run: boolean): boolean => run && (role === 'open' || role === 'cross' || role === 'round');

/** how high (body heights) a foot in a step of `role` is at `u` (0..1) through it (`run`: in the approach) */
export function stepLift(role: StepRole, u: number, run = false): number {
  return (runs(role, run) ? N.stride.lift : N.lift[role]) * Math.sin(Math.PI * u);
}

/**
 * Where a foot in a step of `role` is toward the net (body heights, + toward it) at `u`, from `from`
 * where it lifted: the crossover goes in front and lands there; the lead foot coming round goes
 * behind the crossed leg; any other step lands level with the body. In the approach (`run`) the
 * body is side-on and the legs pass under it as a runner's: a stride lands `stride.front` in front,
 * and the brake step comes round `stride.behind`.
 */
export function stepFront(role: StepRole, u: number, from: number, run = false): number {
  const e = smooth01(u);
  const R = runs(role, run);
  if (role === 'cross') return lerp(from, R ? N.stride.front : N.front, e);
  return lerp(from, 0, e) - (role === 'round' ? (R ? N.stride.behind : N.behind) * Math.sin(Math.PI * u) : 0);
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
