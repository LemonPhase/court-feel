import { BALL, CONTACT, COURT } from '../config';
import { clamp, lerp } from '../core/mathx';
import { R, topspinFor, type V3 } from '../physics/ball';
import { flyFor, solveFixedTime } from '../physics/solve';

/**
 * Tips and roll shots: a spot on their floor, and the quickest flight to it a soft hand gives the
 * ball. On film (14 tips of the men's Nations League, 2024-2026) a tip leaves the fingers at about
 * 5 m/s, level or a little down, and is on the floor in 0.5 to 1 s: it goes up only from well off
 * the net or over hands that are still up. Pure functions, the same for you and the AI.
 */

export type SoftShot = 'tip' | 'roll';

/** hands over the net in the ball's way: where along the net, half how wide, and how high their tops are `t` s after the touch */
export interface HandsUp {
  x: number;
  half: number;
  top: (t: number) => number;
}

/** how high (m) a drag-free ball that lands on the floor `T` s after the touch is, `t` s after it */
function heightAt(y0: number, T: number, t: number): number {
  const vy = (R - y0) / T + (BALL.gravity * T) / 2;
  return y0 + vy * t - (BALL.gravity * t * t) / 2;
}

/**
 * How long (s) a soft ball from `p0` takes to the floor at (x, z): the shortest time at which it
 * leaves the hand no faster than the shot goes (`CONTACT.soft`) and clears the tape and the hands
 * in its way, by `clear` times what a clean touch does. The highest lob there is when nothing clears.
 */
export function softTime(
  shot: SoftShot,
  p0: V3,
  x: number,
  z: number,
  netTop: number,
  hands: readonly HandsUp[],
  clear = 1,
  hang = 0,
): number {
  const S = CONTACT.soft;
  const dist = Math.hypot(x - p0.x, z - p0.z);
  const over = Math.sign(z) !== Math.sign(p0.z);
  const n = Math.round((S.time[1] - S.time[0]) / S.step);
  for (let i = 0; i <= n; i++) {
    const T = S.time[0] + i * S.step;
    const vy = (R - p0.y) / T + (BALL.gravity * T) / 2;
    if (Math.hypot(dist / T, vy) > S[shot].speed) continue;
    if (over && !clears(p0, x, z, T, netTop + R + S.tape * clear, hands, R + S.hands * clear)) continue;
    return Math.min(S.time[1], T + hang);
  }
  return S.time[1];
}

/** does the flight pass over the tape (above `tape`) and over every pair of hands on its way (by `room`), either side of the net */
function clears(p0: V3, x: number, z: number, T: number, tape: number, hands: readonly HandsUp[], room: number): boolean {
  const vz = (z - p0.z) / T;
  const vx = (x - p0.x) / T;
  if (heightAt(p0.y, T, -p0.z / vz) < tape) return false;
  const band = CONTACT.soft.band;
  for (const at of [-band, 0, band]) {
    const t = (at - p0.z) / vz;
    // (a plane behind the hand that hits it)
    if (t < 0 || t > T) continue;
    const bx = p0.x + vx * t;
    for (const h of hands) if (Math.abs(bx - h.x) < h.half + R && heightAt(p0.y, T, t) < h.top(t) + room) return false;
  }
  return true;
}

/** the velocity (`out`) and spin (`w`) that take a soft ball from `p0` to the floor at (x, z) in `T` s */
export function softLaunch(shot: SoftShot, p0: V3, x: number, z: number, T: number, out: V3, w: V3): void {
  topspinFor(x - p0.x, z - p0.z, CONTACT.soft[shot].spin, w);
  solveFixedTime(p0, { x, y: R, z }, T, w, out);
}

const _end: V3 = { x: 0, y: 0, z: 0 };
/** how high (m) the ball sent by `softLaunch` peaks */
export function softPeak(p0: V3, v: V3, w: V3, T: number): number {
  return flyFor(p0, v, w, T, _end);
}

/**
 * How deep (m) a soft shot is aimed, from the depth the same look would spike to (`spike`, of
 * `range`): a tip lands just behind the block and a roll over it, so the look that hits mid court
 * tips short.
 */
export function softDepth(shot: SoftShot, spike: number, range: readonly [number, number]): number {
  const [lo, hi] = CONTACT.soft[shot].aim;
  return lerp(lo, hi, clamp((Math.abs(spike) - range[0]) / (range[1] - range[0]), 0, 1));
}

/** a spot kept inside their lines by `inside` m */
export function keepIn(x: number, inside: number): number {
  return clamp(x, -COURT.halfWidth + inside, COURT.halfWidth - inside);
}
