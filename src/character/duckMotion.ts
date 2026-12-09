import { CHARACTER } from '../config';
import { dimsFor } from '../game/proportions';

/** the lower back's share of a forward lean (the rest is the chest's, as the animator splits it) */
const SPINE_SHARE = 0.55;

/**
 * The body ducking under the net out wide (FIVB 10.1.2: chasing a ball back from the other free zone).
 * `duck` 0..1 is how far into it the body is (`Athlete.duck`), `H` its height and `need` (m) how far the
 * top of the head has to come down to pass under the net's bottom band (`CHARACTER.duck.clear` under
 * it). The knees bend first, as in a crouched run (`drop`), and the trunk leans forward for the rest,
 * as far as the rig's lower back and chest bring the top of the head down: returns how far the hips go
 * down (m) and the forward lean of the trunk (rad, negative forward).
 */
export function duckPose(duck: number, H: number, need: number): { drop: number; spine: number } {
  const D = CHARACTER.duck;
  if (duck <= 0 || need <= 0) return { drop: 0, spine: 0 };
  const d = dimsFor(H);
  // the lower back carries the chest (`spineLen`), the chest the neck up to the skull's base; the head
  // itself stays upright, looking ahead (or at the ball), so all the lean gains is the skull's base
  const low = d.spineLen;
  const high = d.chestLen + d.neckLen + d.headLen;
  const down = (lean: number) => low * (1 - Math.cos(SPINE_SHARE * lean)) + high * (1 - Math.cos(lean));
  // the knees first, and deeper when all the lean there is would not be enough (a tall player, a low net)
  const drop = Math.min(need, Math.max(D.drop * H, Math.min(D.deep * H, need - down(D.lean))));
  const rest = need - drop;
  let lo = 0;
  let hi = D.lean;
  if (down(hi) > rest)
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (down(mid) < rest) lo = mid;
      else hi = mid;
    }
  return { drop: drop * duck, spine: -hi * duck };
}
