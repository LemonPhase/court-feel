import { COURT, type AiTuning } from '../config';
import type { V3 } from '../physics/ball';
import { softTime, type HandsUp, type SoftShot } from '../game/softShot';
import type { Digger } from './openShot';

/** a spot for a tip or a roll shot, and by how long (s) the quickest digger misses it (negative: they could get there) */
export interface SoftSpot {
  shot: SoftShot;
  x: number;
  z: number;
  margin: number;
  /** how long the ball takes to get there (s) */
  time: number;
}

/**
 * Where to put a tip or a roll shot: the spot on their floor the defence is furthest from in time,
 * with the ball sent over the tape and the hands in its way as quickly as a soft hand can
 * (`softTime`). A tip is played because the floor there is open: behind the block, in the middle, down
 * the line past the last pair of hands. Of the spots within `AI.softShot.near` s of the best, one is
 * taken at random, so a hitter does not go to one place.
 */
export function softSpot(
  ai: AiTuning,
  shot: SoftShot,
  from: V3,
  opp: 1 | -1,
  netTop: number,
  diggers: readonly Digger[],
  hands: readonly HandsUp[],
  rand: () => number,
): SoftSpot {
  const S = ai.softShot;
  const [near, far] = S[shot];
  const found: SoftSpot[] = [];
  const hw = COURT.halfWidth - S.inside;
  const deep = Math.round((far - near) / S.along);
  for (let i = 0; i <= S.across; i++) {
    const x = hw * ((2 * i) / S.across - 1);
    if (Math.abs(x - from.x) > S.reach) continue;
    for (let k = 0; k <= deep; k++) {
      const z = near + k * S.along;
      const T = softTime(shot, from, x, opp * z, netTop, hands);
      let margin = Infinity;
      for (const d of diggers) {
        const run = Math.max(0, Math.hypot(x - d.x, opp * z - d.z) - ai.digReach);
        margin = Math.min(margin, d.ready + run / d.speed - T);
      }
      found.push({ shot, x, z: opp * z, margin, time: T });
    }
  }
  const best = Math.max(...found.map((s) => s.margin));
  const good = found.filter((s) => s.margin >= best - S.near);
  return good[Math.min(good.length - 1, Math.floor(rand() * good.length))];
}
