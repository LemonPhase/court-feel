import { CONTACT, COURT } from '../config';
import type { BallEnv } from '../physics/ball';
import { clamp } from '../core/mathx';
import type { BallEntity } from './ballEntity';
import { crossesOutside, type Judge } from './judge';

/**
 * A chase (FIVB 2025-2028, 10.1.2): team `team` may go after the live ball into the other team's free
 * zone on the `sx` side of the court (+1/-1 along x), and play it back outside the antenna on that side.
 */
export interface Chase {
  team: 1 | -1;
  sx: 1 | -1;
}

/**
 * Whether a chase is on: the live ball came from a team's first hit (or off its block: a block is no
 * hit, casebook 3.9), and it has gone over the net outside an antenna and not come back (the judge has
 * it out wide), or is going to on its way down. A serve, a second or third hit (10.1.2.3) and a ball
 * over between the antennae (casebook 3.13.4) are never chased; nor is one going under the net.
 */
export function chaseOf(judge: Judge, ball: BallEntity, env: BallEnv): Chase | null {
  if (!judge.armed || !ball.inPlay || ball.state.rest) return null;
  judge.see(ball);
  const wide = judge.outWide;
  if (wide !== null) return { team: wide, sx: judge.wideSide || 1 };
  const lt = ball.lastTouch;
  if (!lt || lt.side === 0 || lt.kind === 'serve' || lt.kind === 'feed') return null;
  const team = lt.side;
  if (judge.hitsBy === team && judge.hits >= 2) return null;
  if (ball.pos.z * team <= 0) return null;
  const pred = ball.ensurePrediction(env);
  if (pred.netCrossT < 0 || (pred.landT >= 0 && pred.netCrossT > pred.landT)) return null;
  const c = pred.netCross;
  if (!crossesOutside(c.x)) return null;
  if (c.y < env.netTop - COURT.netDepth && Math.abs(c.x) <= COURT.netHalfLength) return null;
  return { team, sx: c.x >= 0 ? 1 : -1 };
}

/**
 * Where a ball chased into the other team's free zone is played back to (`CONTACT.playBack`): over
 * the net's line `out` m outside the antenna on its side, and on along the same line into our side,
 * where a team-mate plays the third ball. From the ball at `from`, for team `team`, on side `sx`.
 */
export function playBackTarget(
  from: { x: number; z: number },
  sx: 1 | -1,
  team: 1 | -1,
): { x: number; y: number; z: number; apex: number } {
  const P = CONTACT.playBack;
  const cx = sx * (COURT.antennaX + P.out);
  let dx = cx - from.x;
  let dz = -from.z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  const maxX = COURT.halfWidth + COURT.freeZoneSide - P.edge;
  const maxZ = COURT.halfLength + COURT.freeZoneEnd - P.edge;
  const x = clamp(cx + dx * P.depth, -maxX, maxX);
  const z = team * clamp(dz * team * P.depth, P.near, maxZ);
  return { x, y: P.y, z, apex: P.apex };
}
