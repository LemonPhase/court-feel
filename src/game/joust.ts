import { CONTACT, COURT } from '../config';
import { clamp, clamp01, lerp, wrapAngle, yawFromDir } from '../core/mathx';
import type { V3 } from '../physics/ball';
import type { Athlete } from './athlete';

/**
 * The joust: a ball on top of the net that a player from each team has a hand on. It is held between
 * them for a moment (that is no fault: FIVB 9.1.2.3), and whoever pushes last and harder puts it
 * down on the other side. The team it falls to has its three hits (9.1.2.2); out, it is the fault of
 * the team across the net from where it lands. Away from the net there is nobody to push against:
 * the hand carries the ball, a lift (9.2.2, 9.3.3). Pure functions, for you and the AI.
 *
 * Everywhere else a ball leaves the hand at the moment it is touched: this is the one exception, and
 * the rules make the same one. So the same press away from the net (`CONTACT.joust.net`) is drawn the
 * same way and called a lift. Turned down: ignoring the press there, which leaves a player wondering
 * what they did wrong, and turning it into a tip, which hands out a free shot for the wrong decision.
 *
 * Who wins leans on the push: its timing first (hands that waited for the ball have little left to
 * push with, as coaches teach), then how high and how square they are. The better push wins most of the
 * time, not always. Near a sideline, looking out past it wipes the ball off their hands.
 *
 * It takes two to hold a ball: a blocker who hides their hands leaves the other carrying it alone, and
 * that is a lift too (MatusGib, 2026-12-26). A tip never holds the ball, however it is timed.
 */

/** how the hands go to it: one arm (an arm already drawn, or a ball out to the side), both, or both and then swept along the net */
export type JoustForm = 'one' | 'two' | 'swipe';

/** two players on the same ball over the net (or one, carrying it: a lift) */
export interface Joust {
  /** who went for it, and who is across the net from them */
  by: Athlete;
  rival: Athlete | null;
  /** when both had it, and when it comes out (sim time) */
  t0: number;
  end: number;
  /** the side that wins the push, and the ball's speed out of it */
  won: 1 | -1;
  out: V3;
  /** how far off each one's push was (s, + late; null: they only held the hands up), `by` first */
  off: [number | null, number | null] | null;
  /** carried by one player: it was too far off the net to begin with, not that nobody pushed back */
  far?: boolean;
}

/** the ball is where a player in the air can get a joust's hands to it: near enough, and not round behind them (`CONTACT.joust.turn`) */
export function inJoustReach(a: Athlete, at: { x: number; y: number; z: number }, feet: V3 = a.pos): boolean {
  const J = CONTACT.joust;
  const up = at.y - feet.y;
  const dx = at.x - feet.x;
  const dz = at.z - feet.z;
  if (Math.hypot(dx, dz) > J.overhead && Math.abs(wrapAngle(yawFromDir(dx, dz) - a.yaw)) > J.turn) return false;
  return (
    Math.abs(at.x - feet.x) < J.side &&
    (feet.z - at.z) * a.side < J.ahead &&
    (feet.z - at.z) * a.side > -J.behind &&
    up > a.standReach * J.low &&
    up < a.standReach + J.over
  );
}

/** how well timed a push is (0 to 1): on the ball as the hands get up there. Hands that `wait` s for it have nothing left to push with, late ones (below 0) are pushed first */
export function pushTiming(wait: number): number {
  const [early, late] = CONTACT.joust.window;
  const off = wait > 0 ? wait / early : -wait / late;
  return clamp01(1 - Math.max(0, off - 1) / CONTACT.joust.fade);
}

/** how strong a push is (0 to about 1): its timing first, then how high the hand is over the ball, the arm, and how square the body is behind it */
export function pushStrength(a: Athlete, timing: number, ball: V3, hands: 1 | 2): number {
  const W = CONTACT.joust.weigh;
  const over = clamp01((a.pos.y + a.standReach - ball.y) / CONTACT.joust.high);
  const square = 1 - clamp01(Math.abs(ball.x - a.pos.x - a.reachX) / CONTACT.joust.side);
  return W.timing * timing + W.over * over + W.power * clamp01(a.stats.power - 0.5) + W.square * square + (hands === 2 ? W.two : 0);
}

/** how likely the first push is to beat the second */
export function winChance(ours: number, theirs: number): number {
  return 1 / (1 + Math.exp(-CONTACT.joust.sharp * (ours - theirs)));
}

/**
 * How the ball comes out of a joust: down on the side that lost it, close to the net; swept out along
 * the net by a `swipe` that won (`dir` along x: out past the sideline it is nearer to), on to the
 * swiper's own side of the antenna; or, with nobody clearly stronger, squeezed up.
 */
export function joustRelease(
  won: 1 | -1,
  clear: number,
  form: JoustForm,
  x: number,
  aimX: number,
  roll: number,
  out: V3,
): 'down' | 'swipe' | 'up' {
  const J = CONTACT.joust;
  if (clear < J.squeeze) {
    out.x = (roll - 0.5) * J.up.side;
    out.y = J.up.speed;
    out.z = -won * J.up.over;
    return 'up';
  }
  if (form === 'swipe') {
    const speed = lerp(J.swipe.speed[0], J.swipe.speed[1], clear);
    out.x = Math.sign(aimX || x) * speed;
    out.y = -J.swipe.down;
    out.z = won * J.swipe.back;
    return 'swipe';
  }
  out.x = clamp(aimX, -1, 1) * J.down.side;
  out.y = -lerp(J.down.speed[0], J.down.speed[1], clear);
  out.z = -won * lerp(J.down.over[0], J.down.over[1], clear);
  return 'down';
}

/** a look (`dirX`, `dirZ` along the floor) that sends a joust at `x` out along the net, not through it: past the nearer sideline, near enough to get there */
export function swipes(x: number, dirX: number, dirZ: number): boolean {
  const J = CONTACT.joust.swipe;
  return Math.abs(dirX) > Math.abs(dirZ) * J.look && dirX * x > 0 && COURT.halfWidth - Math.abs(x) < J.near;
}
