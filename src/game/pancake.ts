import { CONTACT, PLAYER, SIM } from '../config';
import { clamp, dirFromYaw, lerp, rightFromYaw, smooth01, wrapAngle, yawFromDir } from '../core/mathx';
import { diveSpeedAfter } from './dive';
import { diveFront, diverClear } from './diveRoom';

/** a dive on one arm (`Athlete.lunge`): the hand that goes flat on the floor under the ball, the other takes the fall */
export interface Lunge {
  /** the hand that reaches: +1 right, -1 left */
  side: 1 | -1;
  /** the speed (m/s) the leg drives the body to */
  to: number;
  /** where on the floor it reaches for: where the ball comes down, followed no quicker than `PLAYER.pancake.sweep` */
  ball: { x: number; z: number };
  /** where the middle of that hand is on the floor */
  at: { x: number; z: number };
  /** the ball went down right beside the hand and came up off it (`CONTACT.pancake.beside`): the hand goes after it no more */
  beside?: boolean;
}

type Floor = { x: number; z: number };

/** how far along the floor a body going `v` m/s gets in `t` s of a lunge driven to `to` m/s */
function slid(v: number, to: number, t: number): number {
  const dt = 1 / SIM.hz;
  let d = 0;
  for (let i = 1; i <= Math.round(t * SIM.hz); i++) {
    v = diveSpeedAfter(v, i * dt, dt, to);
    d += v * dt;
  }
  return d;
}

/**
 * Where the middle of the reaching hand is, `t` s into the lunge of a player `H` m tall whose feet's point
 * is at `feet`: under the ball (`ball`, where it comes down) as far as the arm gets from its shoulder
 * (`PLAYER.pancake`), and no further.
 */
export function handSpot(feet: Floor, yaw: number, H: number, t: number, side: 1 | -1, ball: Floor, out: Floor): Floor {
  const P = PLAYER.pancake;
  const f = dirFromYaw(yaw);
  const r = rightFromYaw(yaw);
  const u = smooth01(t / P.down);
  const ahead = lerp(P.shoulder[0], P.shoulder[1], u) * H;
  const sx = feet.x + f.x * ahead + r.x * side * P.wide * H;
  const sz = feet.z + f.z * ahead + r.z * side * P.wide * H;
  const dx = ball.x - sx;
  const dz = ball.z - sz;
  // (from straight ahead of the shoulder, + is out to its own side. A ball that ends up behind it is not followed round the back)
  const way = clamp(Math.atan2((dx * r.x + dz * r.z) * side, Math.max(dx * f.x + dz * f.z, P.near * H)), -P.across, P.out);
  const l = clamp(Math.hypot(dx, dz), P.near * H, lerp(P.near, P.arm, u) * H);
  const [c, s] = [Math.cos(way) * l, Math.sin(way) * l * side];
  out.x = sx + f.x * c + r.x * s;
  out.z = sz + f.z * c + r.z * s;
  return out;
}

export interface PancakePlan {
  /** the way to go, how long to hold it (s; 0 is now), the hand and the speed the leg drives to */
  yaw: number;
  wait: number;
  side: 1 | -1;
  to: number;
  /** how far (m) the hand is from under the ball when it comes down */
  miss: number;
}

/**
 * The lunge that puts one hand flat under a ball coming down on the floor at `ball` in `ball.t` s. The hand
 * is the one on the ball's side, or the better one (`hand`) for a ball straight ahead of the way the player
 * goes (`yaw`). `turn`, `wait`, `fit`: how far (rad) the body may turn to it, how long (s) an early lunge is
 * held back, and how much of the push is measured to the ball (0-1; the rest is all the leg has). Pure.
 */
export function planPancake(
  body: { pos: Floor; vel: Floor; height: number; hand: 1 | -1; refSide: 1 | -1 },
  yaw: number,
  ball: Floor & { t: number },
  turn: number,
  wait: number,
  fit: number,
): PancakePlan {
  const P = PLAYER.pancake;
  const H = body.height;
  const best: PancakePlan = { yaw, wait: 0, side: body.hand, to: 0, miss: Infinity };
  const at = { x: 0, z: 0 };
  // (every other step is close enough to choose from)
  for (let w = 0; w === 0 || (w <= wait && w < ball.t - P.down); w += 2 / SIM.hz) {
    const feet = { x: body.pos.x + body.vel.x * w, z: body.pos.z + body.vel.z * w };
    const dx = ball.x - feet.x;
    const dz = ball.z - feet.z;
    const d = Math.hypot(dx, dz);
    const T = ball.t - w;
    // (+ to the left, as yaw turns)
    const off = wrapAngle(yawFromDir(dx, dz) - yaw);
    const side = Math.abs(off) > P.beside ? (off > 0 ? -1 : 1) : body.hand;
    // the ball in line with that shoulder, a little inside it
    const way = yaw + clamp(off + side * Math.asin(Math.min(1, (P.line * H) / Math.max(d, P.solve.near))), -turn, turn);
    const f = dirFromYaw(way);
    const v = Math.max(0, body.vel.x * f.x + body.vel.z * f.z);
    const most = Math.max(P.speed, v + P.drive);
    // the push that brings the ball to the end of the arm, not one harder than the leg has
    const need = dx * f.x + dz * f.z - (P.shoulder[1] + P.arm * P.stretch) * H;
    let lo = v;
    let hi = most;
    for (let i = 0; i < P.solve.tries; i++) {
      const mid = (lo + hi) / 2;
      if (slid(v, mid, T) < need) lo = mid;
      else hi = mid;
    }
    const to = lerp(most, hi, fit);
    const go = slid(v, to, T);
    handSpot({ x: feet.x + f.x * go, z: feet.z + f.z * go }, way, H, T, side, ball, at);
    let miss = Math.hypot(ball.x - at.x, ball.z - at.z);
    // (a hand still on its way down, or back beside the chest to push up, is not under anything)
    if (T < P.down || T > P.stays - 2 / SIM.hz) miss += 1;
    if (miss >= best.miss - P.solve.near) continue;
    // (nor one whose slide the boards or a post stop first)
    if (!diverClear(feet.x + f.x * go, feet.z + f.z * go, f, diveFront(H, T, true), H, body.refSide)) miss += 1;
    if (miss < best.miss - P.solve.near) Object.assign(best, { yaw: way, wait: w, side, to, miss });
    // (under it is there: nobody is held back for a better one)
    if (best.miss <= CONTACT.pancake.under / 2) break;
  }
  return best;
}

/** the lunge a plan makes at a ball coming down at `ball` */
export function lungeAt(plan: PancakePlan, ball: Floor): Lunge {
  return { side: plan.side, to: plan.to, ball: { x: ball.x, z: ball.z }, at: { x: ball.x, z: ball.z } };
}
