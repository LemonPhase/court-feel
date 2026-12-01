import { PLAYER } from '../config';
import { clamp01, smooth01 } from '../core/mathx';
import { BOARD_H, BOARD_X, BOARD_Z } from '../physics/ball';

/**
 * A running hurdle over the boards, as the body shows it (`Athlete` state `hurdle`, `PLAYER.hurdle`).
 * Pure: the animator (athleteView.ts) asks where each foot, knee, arm and the trunk are at a point
 * `u` (0 at take-off, 1 at touch-down) of the hurdle, and lifts any foot over the boards above them.
 *
 * A hurdle, as a track coach breaks it down (and a volleyball player chasing a ball into the stands
 * does the same, lower and shorter):
 *  1. the lead knee drives up and forward off the last stride, the foot following it up;
 *  2. the lead leg reaches out over the barrier, the trunk leaning into it and the opposite arm
 *     reaching forward with it (the other arm goes back);
 *  3. the trail leg leaves the floor last and comes over folded and turned out to the side, the knee
 *     at hip height and the foot tucked up under it;
 *  4. the lead leg sweeps down to land first, under the body, and the trail knee comes through high
 *     in front into the next stride.
 */

/** a foot in the body's frame: `lat` out to its own side and `fwd` ahead (body heights), `below` the hips (shares of the leg's length) */
export interface HurdleFoot {
  lat: number;
  fwd: number;
  below: number;
}

type Key = [u: number, lat: number, fwd: number, below: number];

/** the lead leg: knee up off the take-off, reaching out over the boards, sweeping down to land first */
const LEAD: Key[] = [
  [0, 0.06, -0.02, 0.86],
  [0.15, 0.06, 0.16, 0.45],
  [0.35, 0.06, 0.3, 0.3],
  [0.55, 0.06, 0.26, 0.5],
  [0.8, 0.07, 0.12, 0.85],
  [1, 0.07, 0.05, 1],
];

/** the trail leg: the last push off the floor, folded and out to the side over the boards, through high in front */
const TRAIL: Key[] = [
  [0, 0.07, -0.15, 0.98],
  [0.2, 0.08, -0.22, 0.75],
  [0.45, 0.2, -0.08, 0.3],
  [0.7, 0.17, 0.04, 0.28],
  [0.88, 0.09, 0.14, 0.5],
  [1, 0.07, 0.1, 0.68],
];

function keyed(keys: Key[], u: number, out: HurdleFoot): HurdleFoot {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [u0, l0, f0, b0] = keys[i];
  const [u1, l1, f1, b1] = keys[i + 1];
  const k = smooth01((u - u0) / (u1 - u0));
  out.lat = l0 + (l1 - l0) * k;
  out.fwd = f0 + (f1 - f0) * k;
  out.below = b0 + (b1 - b0) * k;
  return out;
}

/** where the lead or trail foot is at `u` */
export function hurdleFoot(u: number, lead: boolean, out: HurdleFoot): HurdleFoot {
  return keyed(lead ? LEAD : TRAIL, clamp01(u), out);
}

/** how far the trail knee is turned out to the side (0..1): its knee points sideways, not ahead */
export function trailOut(u: number): number {
  return smooth01((u - 0.12) / 0.2) * (1 - smooth01((u - 0.72) / 0.2));
}

/** the trunk's lean (rad, negative is forward): into the hurdle, then up a little for the landing */
export function hurdleLean(u: number): number {
  const into = smooth01(u / 0.3);
  const up = smooth01((u - 0.6) / 0.4);
  return -0.25 - 0.4 * into + 0.2 * up;
}

/** the arms (wrist from the shoulder, body heights, x out to the arm's own side): the one opposite the lead leg reaches forward, the other goes back */
export function hurdleArm(
  u: number,
  forward: boolean,
  out: { readonly w: [number, number, number]; readonly pole: [number, number, number] },
): void {
  const k = smooth01(u / 0.18) * (1 - 0.5 * smooth01((u - 0.75) / 0.25));
  // written into `out`'s own arrays: the animator calls this for every arm, every frame
  const { w, pole } = out;
  if (forward) {
    w[0] = 0.01;
    w[1] = -0.19 + 0.16 * k;
    w[2] = 0.17 + 0.1 * k;
    pole[0] = 0.7;
    pole[1] = -0.5;
    pole[2] = -0.6;
  } else {
    w[0] = 0.05;
    w[1] = -0.19 - 0.02 * k;
    w[2] = 0.17 - 0.34 * k;
    pole[0] = 0.3;
    pole[1] = -0.1;
    pole[2] = 0.9;
  }
}

/** a foot this near the middle of the boards (m, across them) is over them: half the 0.25 m board and half a shoe */
export const OVER_BOARDS = 0.26;

/** how far (m) before the boards a foot starts to rise for them, so it never pops up */
const RAMP = 0.2;

/**
 * The lowest an ankle at (x, z) may be (m): over the boards it is lifted so the sole clears their top
 * by `PLAYER.hurdle.footClear`, rising to that over the last `RAMP` m before them; anywhere else it
 * is free (0).
 */
export function ankleFloor(x: number, z: number, ankleY: number): number {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  // how far outside each board's slab the foot is (0 over it)
  const side = Math.max(Math.abs(ax - BOARD_X) - OVER_BOARDS, az - BOARD_Z - OVER_BOARDS, 0);
  const end = Math.max(Math.abs(az - BOARD_Z) - OVER_BOARDS, ax - BOARD_X - OVER_BOARDS, 0);
  const w = 1 - smooth01(Math.min(side, end) / RAMP);
  return w * (BOARD_H + PLAYER.hurdle.footClear + ankleY);
}
