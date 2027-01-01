import { COURT, PLAYER } from '../config';
import { BOARD_X, BOARD_Z } from '../physics/ball';

/** how far apart (m) the points on a diver's body are tried: under half the boards' depth, so none slips through them */
const STEP = PLAYER.diveBody.board;

/** how far ahead of the feet's point (m) a diver of height `H` reaches, `t` s into the dive (`PLAYER.diveBody`), on both arms or on one (`flat`) */
export function diveFront(H: number, t: number, flat = false): number {
  const B = PLAYER.diveBody;
  return (t < (flat ? PLAYER.pancake.until : B.until) ? (flat ? PLAYER.pancake.front : B.reach) : B.slide) * H;
}

/** a point the boards, the stands' wall, a post or the referee's stand take up (`refSide`: the side along x the stand is on) */
function solid(x: number, z: number, refSide: 1 | -1): boolean {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  const b = PLAYER.diveBody.board;
  // the boards round the free zone (a band `board` either side of their middle line)
  if (Math.abs(ax - BOARD_X) < b && az < BOARD_Z + b) return true;
  if (Math.abs(az - BOARD_Z) < b && ax < BOARD_X + b) return true;
  // the stands' front wall
  if (ax > COURT.halfWidth + COURT.freeZoneSide + COURT.standsSetback) return true;
  if (az > COURT.halfLength + COURT.freeZoneEnd + COURT.standsSetback) return true;
  // the padded posts, and the referee's stand by one of them
  if (Math.hypot(ax - COURT.postX, z) < COURT.padRadius) return true;
  const R = COURT.refStand;
  const rx = x * refSide;
  return rx > COURT.postX + R.at - R.front && rx < COURT.postX + R.at + R.back && az < R.halfDepth;
}

/**
 * Whether a diver's body is clear of everything solid round the court: the floor it covers from the
 * feet's point at `x`, `z` along unit `dir`, `front` m ahead and `PLAYER.diveBody.side` body heights
 * to each side of it (`H`: the body's height). `refSide`: the side along x the referee's stand is
 * on (+1 as the hall is built; a match's change of ends turns the hall:
 * `setEnds` in src/world/arena.ts). Pure.
 */
export function diverClear(x: number, z: number, dir: { x: number; z: number }, front: number, H: number, refSide: 1 | -1): boolean {
  const w = PLAYER.diveBody.side * H;
  const n = Math.ceil(front / STEP);
  const m = Math.ceil(w / STEP);
  for (let i = 0; i <= n; i++) {
    const u = (front * i) / n;
    for (let j = -m; j <= m; j++) {
      const s = (w * j) / m;
      if (solid(x + dir.x * u - dir.z * s, z + dir.z * u + dir.x * s, refSide)) return false;
    }
  }
  return true;
}
