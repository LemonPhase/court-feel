import { BIG_POINT } from '../config';
import type { Touch } from './ballEntity';
import type { Outcome } from './judge';

/** the points a hall makes a noise about: an ace, a block driven straight down, a very hard spike */
export type BigPointKind = 'ace' | 'monsterBlock' | 'megaSpike';

export interface BigPoint {
  kind: BigPointKind;
  /** the player's team won it */
  won: boolean;
  /** how fast the ball left the hand, or the block (m/s) */
  speed: number;
}

/** the serve, spike or block that can still win the point by itself, and what the other team has done with it since */
interface Deciding {
  kind: BigPointKind;
  side: 1 | -1;
  speed: number;
  /** their hits on it (a block is none) */
  hits: number;
}

/**
 * Watches every touch of a rally, either team's, and says whether the ball that won it was one a hall
 * celebrates. A scorer's reading, as `MatchTally` counts the player's own (src/game/matchStats.ts):
 * the point is the server's or the hitter's when the other team never got a second hit on the ball.
 * - `ace`: a serve that won the point, untouched or shanked.
 * - `megaSpike`: a spike hit at `BIG_POINT.spikeSpeed` or more that won it, untouched or dug badly. Off
 *   the block and out is a kill too, but not this: nobody in a hall roars at a ball off the fingertips.
 * - `monsterBlock`: a block that comes down on the hitter's side untouched, at `BIG_POINT.blockSpeed` or
 *   more off the hands: a stuff, and one of the harder ones.
 *
 * The banner keeps its own words (BLOCKED, KILL, OUT): they say where the ball came down, and this says whose play it was.
 *
 * Only a point the line judge called on the ball asks (`outcome`). One the referee gives for a fault (a
 * lift, four touches, out of rotation) is nobody's big play.
 */
export class BigPointWatch {
  private ball: Deciding | null = null;
  /** the last touch seen: a set of the AI's is reported to no drill, so the call looks at the ball's own */
  private last: Touch | null = null;

  /** the ball was touched (`lt`, the ball's last touch), and left at `speed` (m/s) */
  touch(lt: Touch | null, speed: number): void {
    if (!lt || lt === this.last || lt.side === 0) return;
    this.last = lt;
    const mine = (kind: BigPointKind): void => {
      this.ball = { kind, side: lt.side as 1 | -1, speed, hits: 0 };
    };
    if (lt.kind === 'serve') mine('ace');
    else if (lt.kind === 'block') {
      this.ball = null;
      if (speed >= BIG_POINT.blockSpeed) mine('monsterBlock');
    } else if (lt.kind === 'spike') {
      this.ball = null;
      if (speed >= BIG_POINT.spikeSpeed) mine('megaSpike');
    }
    // any other touch: a second hit of theirs, or one by the team that sent it, and the ball decides nothing now
    else if (this.ball && (lt.side === this.ball.side || ++this.ball.hits > 1)) this.ball = null;
  }

  /** the line judge called the ball: the big point it was, if it was one. `last`: the ball's last touch */
  outcome(o: Outcome, last: Touch | null): BigPoint | null {
    this.touch(last, 0);
    const b = this.ball;
    this.ball = null;
    if (!b || o.winner !== b.side) return null;
    if (b.kind === 'monsterBlock' && (b.hits > 0 || o.kind !== 'in')) return null;
    return { kind: b.kind, won: b.side === 1, speed: b.speed };
  }
}
