import { BALL, COURT } from '../config';
import { hypot2 } from './hypot';

/**
 * The ball on the floor: how flat it goes, and whether any of it touched the court. This is the one
 * rule for a landed ball, in or out (FIVB 8.3, 8.4.1), and everyone who says so asks it: the judge,
 * the AI players who leave a ball, what a touch off the block is called, a ball you let drop.
 *
 * The simulation turns the ball round on the floor in one step, as a point would. Here is what the
 * ball does in the hundredth of a second that stands for (`BALL.onFloor`): it flattens and comes
 * back, and slides on as it does. Nothing here moves the ball.
 */

const R: number = BALL.radius;
const F = BALL.onFloor;

/** a ball meeting the floor: its centre at the first touch (x, z), how fast it slides as it comes down (vx, vz) and as it leaves (ux, uz), and how fast it goes up (up) */
export interface FloorTouch {
  x: number;
  z: number;
  vx: number;
  vz: number;
  ux: number;
  uz: number;
  up: number;
}

/** a floor contact as the physics reports it. One with no `touch` came straight down where it is. */
export interface Landed {
  x: number;
  z: number;
  /** how fast it came down (m/s) */
  impact: number;
  touch?: FloorTouch;
}

/** how fast (m/s) a ball comes down to be pressed in by 0, 1, 2... times `fine`, up to its radius: the work of squeezing the air in it is its energy */
const SPEEDS: readonly number[] = (() => {
  const area = (d: number) => Math.PI * d * (2 * R - d);
  const steps = Math.round(R / F.fine);
  const mid = (i: number) => (i + 0.5) * F.fine;
  let room = 0;
  for (let i = 0; i < 2 * steps; i++) room += area(mid(i)) * F.fine;
  const out = [0];
  let lost = 0;
  let work = 0;
  for (let i = 0; i < steps; i++) {
    // the cap the floor has pushed in is the room the air has lost
    const slice = area(mid(i)) * F.fine;
    const inside = (F.air + BALL.antenna.pressure) * (room / (room - lost - slice / 2)) ** F.gamma;
    work += (inside - F.air) * slice;
    lost += slice;
    out.push(Math.sqrt((2 * work) / BALL.mass));
  }
  return out;
})();

/** how far (m) a ball coming down at `vn` m/s is pressed in at its flattest */
export function flattens(vn: number): number {
  let lo = 0;
  let hi = SPEEDS.length - 1;
  if (vn >= SPEEDS[hi]) return R;
  while (hi - lo > 1) {
    const i = (lo + hi) >> 1;
    if (SPEEDS[i] <= vn) lo = i;
    else hi = i;
  }
  return (lo + (vn - SPEEDS[lo]) / (SPEEDS[hi] - SPEEDS[lo])) * F.fine;
}

/** how long (s) it is on the floor: there and back as on a spring */
export const timeDown = (vn: number, depth: number) => (Math.PI * depth) / vn;

/** the radius (m) of the flat patch of a ball pressed in by `d` */
export const patch = (d: number) => Math.sqrt(d * (2 * R - d));

/** how far it is pressed in at `u` (0..1) of its time on the floor */
export const pressed = (depth: number, u: number) => depth * Math.sin(Math.PI * u);

/** how far its centre has slid at `u` of its `time` on the floor: the floor's grip changes its speed as hard as the ball presses */
export function slid(v: number, leaving: number, time: number, u: number): number {
  return time * (v * u + ((leaving - v) / 2) * (u - Math.sin(Math.PI * u) / Math.PI));
}

/**
 * By how much (m) the ball missed the court: from the nearest its flat patch came at any moment of
 * the contact to the outer edge of the lines. 0: some of it touched the line, or the court.
 */
export function missedBy(e: Landed): number {
  const t = e.touch;
  const cx = t ? t.x : e.x;
  const cz = t ? t.z : e.z;
  let least = past(cx, cz);
  if (least === 0) return 0;
  const depth = flattens(e.impact);
  const time = timeDown(e.impact, depth);
  for (let i = 1; i < F.looks; i++) {
    const u = i / F.looks;
    const x = t ? cx + slid(t.vx, t.ux, time, u) : cx;
    const z = t ? cz + slid(t.vz, t.uz, time, u) : cz;
    least = Math.min(least, past(x, z) - patch(pressed(depth, u)));
    if (least <= 0) return 0;
  }
  return least;
}

/** the ball came down in: some of it touched the court, lines included (FIVB 8.3) */
export const landsIn = (e: Landed) => missedBy(e) === 0;

/** a ball's time on the floor, for whoever draws it (flat, so a replay can keep it): when it first touched (s), for how long, and how far it is pressed in */
export type FloorStay = FloorTouch & { t: number; time: number; depth: number };

/** the stay of a ball that came down at `t` */
export function stay(e: Landed, t: number): FloorStay {
  const touch = e.touch ?? { x: e.x, z: e.z, vx: 0, vz: 0, ux: 0, uz: 0, up: 0 };
  const depth = flattens(e.impact);
  return { ...touch, t, depth, time: timeDown(e.impact, depth) };
}

/** where the ball's centre is at `t` of its stay: pressed in, and slid on. Drawn there, the floor cuts it in its patch */
export function onFloorAt(s: FloorStay, t: number, out: { x: number; y: number; z: number }): void {
  const u = Math.min(1, Math.max(0, (t - s.t) / s.time));
  out.x = s.x + slid(s.vx, s.ux, s.time, u);
  out.y = R - pressed(s.depth, u);
  out.z = s.z + slid(s.vz, s.uz, s.time, u);
}

/** from a point on the floor to the nearest of the court, 0 on it. The lines are in it: their outer edge is its edge (FIVB 1.3.2, `Arena.buildLines`) */
function past(x: number, z: number): number {
  return hypot2(Math.max(0, Math.abs(x) - COURT.halfWidth), Math.max(0, Math.abs(z) - COURT.halfLength));
}
