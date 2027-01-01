import { ASSIST, PLAYER, SIM } from '../config';
import { clamp, dirFromYaw, lerp, smooth01, wrapAngle, yawFromDir } from '../core/mathx';

/**
 * A diver's speed along the floor `dt` s later, `t` s into the dive: the push-off leg drives a slow
 * one on, nothing slows them in the air, the floor takes some as they land on it and then brakes them.
 * `to`: the speed a lunge on one arm is driven to instead (pancake.ts), the harder push.
 */
export function diveSpeedAfter(speed: number, t: number, dt: number, to?: number): number {
  if (t >= PLAYER.diveAir) return Math.max(0, speed - (t - dt < PLAYER.diveAir ? PLAYER.diveLand : 0) - PLAYER.diveDecel * dt);
  if (t >= PLAYER.diveDown) return speed;
  const [most, push] = to === undefined ? [PLAYER.diveSpeed, PLAYER.divePush] : [to, PLAYER.pancake.push];
  return Math.max(speed, Math.min(most, speed + push * dt));
}

/** how long (s) a dive begun at `speed` m/s (and driven to `to`, on one arm) takes to slide to a stop */
export function diveStop(speed: number, to?: number): number {
  const dt = 1 / SIM.hz;
  let t = 0;
  let v = speed;
  while (t < PLAYER.diveAir || v > 0) {
    t += dt;
    v = diveSpeedAfter(v, t, dt, to);
  }
  return t;
}

/** how far past where the feet left from a diver's hands are, `t` s into a dive begun at `speed` m/s: the body's way, plus the arms' stretch */
export function diveReach(speed: number, t: number): number {
  const dt = 1 / SIM.hz;
  let d = lerp(PLAYER.diveHands, PLAYER.diveArm, smooth01(t / PLAYER.diveDown));
  let v = Math.max(0, speed);
  for (let s = dt; s <= t; s += dt) {
    v = diveSpeedAfter(v, s, dt);
    d += v * dt;
  }
  return d;
}

/**
 * Aim assist for a player's dive (`ASSIST.dive`). Like the set's footwork it helps the body, never
 * the ball. The player dives along `yaw`; the body turns from that at the ball, up to `turn` rad,
 * and a dive that is a bit early is held back, up to `wait` s, until the hands get there with the
 * ball. `ball` is where it comes down to a diver's hands, and in how long (`t` s). Returns the way
 * to go, how long to hold it (0 is now), how far (m) from the ball the middle of the arms is then
 * (`near` at the least), and whether that is short of it. Pure: no scene, no DOM.
 */
export function planDive(
  feet: { x: number; z: number },
  vel: { x: number; z: number },
  yaw: number,
  ball: { x: number; z: number; t: number },
  turn: number,
  wait: number,
): { yaw: number; wait: number; miss: number; short: boolean } {
  const best = { yaw, wait: 0, miss: Infinity, short: false };
  const dt = 1 / SIM.hz;
  for (let w = 0; w === 0 || (w <= wait && w < ball.t); w += dt) {
    // (the feet carry on as they are until the dive starts)
    const dx = ball.x - feet.x - vel.x * w;
    const dz = ball.z - feet.z - vel.z * w;
    const way = yaw + clamp(wrapAngle(yawFromDir(dx, dz) - yaw), -turn, turn);
    const f = dirFromYaw(way);
    const reach = diveReach(vel.x * f.x + vel.z * f.z, ball.t - w);
    // (near enough to the middle of the arms is there: nobody is held back for a better touch)
    const miss = Math.max(ASSIST.dive.near, Math.hypot(dx - f.x * reach, dz - f.z * reach));
    if (miss >= best.miss) continue;
    best.miss = miss;
    best.short = dx * f.x + dz * f.z > reach;
    best.yaw = way;
    best.wait = w;
  }
  return best;
}
