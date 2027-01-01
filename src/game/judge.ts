import { COURT } from '../config';
import { footprint, R, type CollisionEvent } from '../physics/ball';
import type { BallEntity, Touch } from './ballEntity';

/**
 * How a rally ended. `their-space`: a team played the ball wholly in the other team's space when it
 * was not theirs to play there (FIVB 9, 11.4.1; casebook 3.13.4). `interference`: the other team played
 * a ball that is being chased back from their free zone (10.1.2.2: they may not stop it; casebook 3.13).
 */
export type OutcomeKind = 'in' | 'out' | 'antenna' | 'outside-antenna' | 'under-net' | 'their-space' | 'interference';

export interface Outcome {
  kind: OutcomeKind;
  /** court side where the ball ended (+1 user side, -1 opponent side) */
  side: 1 | -1;
  x: number;
  z: number;
  /** the side that wins the point */
  winner: 1 | -1;
  /** did the ball touch the net on the way */
  netTouch: boolean;
}

/** a ball that crossed the net's plane outside the crossing space: who sent it, to which side, past which antenna, when */
interface Wide {
  team: 1 | -1;
  to: 1 | -1;
  sx: 1 | -1;
  t: number;
}

/** the ball crosses the net's plane at `x` outside the crossing space: past an antenna, or past the net's end (no net to go under there) */
export function crossesOutside(x: number): boolean {
  return Math.abs(x) > COURT.antennaX - R * 0.5 || Math.abs(x) > COURT.netHalfLength;
}

/** the ball comes down on the court: some part of what touches the floor is on it, the lines counted in (8.3, 8.4.1) */
export function landsIn(e: Pick<CollisionEvent, 'x' | 'z' | 'impact'>): boolean {
  const past = Math.hypot(Math.max(0, Math.abs(e.x) - COURT.halfWidth), Math.max(0, Math.abs(e.z) - COURT.halfLength));
  return past <= footprint(e.impact);
}

/**
 * Line judge: watches the live ball and reports the first rally-ending event
 * (floor contact in/out, antenna touch, a ball out wide that can no longer be saved).
 *
 * A ball that crosses the net's plane outside the antennae (or under the net's end) is out (FIVB
 * 2025-2028, 8.4.4), but a team's first hit (or a ball off its block) is not dead there: the team that
 * sent it may chase it into the other team's free zone and play it back outside the antenna on the
 * same side (10.1.2). So it is called when it can no longer be saved: where it lands (OUT, or OUTSIDE
 * ANTENNA when it comes down in the other court), as it comes over their court (casebook 3.1), or when
 * it comes back between the antennae. Calling it at the crossing labelled a pass shanked metres wide
 * "antenna" (#110). Off the team's second or third hit (10.1.2.3, new in 2025), or a serve (12.6.2.2),
 * it is out the moment it crosses; so is a ball going back over outside an antenna to the side that
 * touched it last (off its block over the other side: 10.1.2 is only for the other team's free zone).
 * The other team may not stop the chase (10.1.2.2): their touch on it is their fault. And a team may
 * play the ball in the other team's space only on such a chase (9): elsewhere a touch on a ball wholly
 * past the net is their fault, a block apart (11.1.1).
 */
export class Judge {
  armed = false;
  private prevZ = 0;
  private prevX = 0;
  private prevY = 0;
  netTouch = false;
  crossings = 0;
  private wide: Wide | null = null;
  /** the team that touched the ball last, and how many of its three hits that was (a block is none: 9.1, 14.4.1) */
  hitsBy: 1 | -1 | 0 = 0;
  hits = 0;
  /** the last touch counted (every new one is counted once, armed or not: the AI setter's set does not arm the judge) */
  private counted: Touch | null = null;
  /** a fault the last touch made, called on the next step */
  private fault: Outcome | null = null;

  /** on every clean touch; a ball out wide stays out wide through the touches of a live rally */
  arm(ball: BallEntity): void {
    if (!this.armed) this.wide = null;
    this.armed = true;
    this.see(ball);
    this.prevZ = ball.pos.z;
    this.prevX = ball.pos.x;
    this.prevY = ball.pos.y;
    this.netTouch = false;
    this.crossings = 0;
  }

  /** the ball is dead or thrown away: a crossing it made out wide goes with it, and so does the count of hits (the next rep starts at none) */
  disarm(): void {
    this.armed = false;
    this.wide = null;
    this.fault = null;
    this.hitsBy = 0;
    this.hits = 0;
  }

  /** the side (along x) a live ball out wide went past its antenna, or 0 */
  get wideSide(): 1 | -1 | 0 {
    return this.armed && this.wide ? this.wide.sx : 0;
  }

  /**
   * A player has just played the ball where it is now (the simulation says so for every clean touch,
   * before it arms the judge): a touch on a ball wholly past the net is a fault unless it is a block
   * (11.1.1) or the team's chase of its own ball out wide (10.1.2). Called on the next step.
   */
  played(ball: BallEntity): void {
    this.see(ball);
    const lt = ball.lastTouch;
    if (!lt || lt.side === 0 || lt.kind === 'block') return;
    const w = this.armed ? this.wide : null;
    if (ball.pos.z * lt.side < -R && !(w && w.team === lt.side)) this.fault = this.make('their-space', ball.pos.x, ball.pos.z, lt.side);
  }

  /** a new touch: the team's hits (each touch is counted once, whether or not it arms the judge, whoever asks first) */
  see(ball: BallEntity): void {
    const lt = ball.lastTouch;
    if (!lt || lt === this.counted) return;
    this.counted = lt;
    const side = lt.side;
    if (lt.kind === 'block' || lt.kind === 'serve' || lt.kind === 'feed' || side === 0) {
      this.hitsBy = side;
      this.hits = 0;
    } else if (side === this.hitsBy) this.hits++;
    else {
      this.hitsBy = side;
      this.hits = 1;
    }
  }

  /**
   * The team whose ball crossed the net outside the antennae and is still live, or null. It is
   * already out: a drill that ends a rep on the other team's touch (a dig, a pass of the serve, a
   * block) leaves that ball to the judge, which calls it OUT (ANTENNA) in the same step.
   */
  get outWide(): 1 | -1 | null {
    return this.armed && this.wide ? this.wide.team : null;
  }

  /** call after each ball step */
  step(ball: BallEntity, events: CollisionEvent[], netTop: number): Outcome | null {
    if (!this.armed || !ball.active) return null;
    this.see(ball);
    const p = ball.pos;
    const lastSide: 1 | -1 = (ball.lastTouch?.side || (this.prevZ >= 0 ? 1 : -1)) as 1 | -1;
    let res: Outcome | null = this.fault;
    this.fault = null;
    const wide = this.wide;
    // crossing the net plane
    if (!res && this.prevZ !== 0 && Math.sign(p.z) !== Math.sign(this.prevZ)) {
      const f = this.prevZ / (this.prevZ - p.z);
      const cx = this.prevX + (p.x - this.prevX) * f;
      const cy = this.prevY + (p.y - this.prevY) * f;
      this.crossings++;
      // past the net's end there is no net to go under: that is outside the antenna too
      const pastNet = Math.abs(cx) > COURT.netHalfLength;
      const outside = crossesOutside(cx);
      const to: 1 | -1 = p.z >= 0 ? 1 : -1;
      const lt = ball.lastTouch;
      if (wide) {
        // coming back: only outside the antenna it went out past (10.1.2)
        if (outside && Math.sign(cx) === wide.sx) this.wide = null;
        else res = this.make('outside-antenna', p.x, p.z, wide.team);
      } else if (cy < netTop - COURT.netDepth && !pastNet) {
        res = this.make('under-net', p.x, p.z, lastSide);
      } else if (outside) {
        // a serve (a drill's feed, the coach's or the machine's, is one too), a second or third hit, or a
        // ball going back over to its own side: out here; a first hit (or a ball off a block) may still
        // be chased back
        const hits = this.hitsBy === lastSide ? this.hits : 0;
        if (lt?.kind === 'serve' || lt?.kind === 'feed' || hits >= 2 || to === lastSide)
          res = this.make('outside-antenna', p.x, p.z, lastSide);
        else this.wide = { team: lastSide, to, sx: cx >= 0 ? 1 : -1, t: lt?.t ?? 0 };
      }
    }
    const w = this.wide;
    // the other team plays a ball that went out wide: they may not stop it coming back
    if (!res && w && ball.lastTouch && ball.lastTouch.side === w.to && ball.lastTouch.t > w.t) {
      res = this.make('interference', p.x, p.z, w.to);
    }
    // out wide, it comes over their court: it can no longer come back outside the antenna (casebook 3.1)
    if (!res && w && p.z * w.to > R && Math.abs(p.x) <= COURT.halfWidth - R && Math.abs(p.z) <= COURT.halfLength - R) {
      res = this.make('outside-antenna', p.x, p.z, w.team);
    }
    if (!res) {
      for (const e of events) {
        if (e.kind === 'net' || e.kind === 'tape') this.netTouch = true;
        if (e.kind === 'antenna') {
          res = this.make('antenna', e.x, e.z, lastSide);
          break;
        }
        if (e.kind === 'post' || e.kind === 'board' || e.kind === 'wall' || e.kind === 'ceiling') {
          res = this.make('out', e.x, e.z, w ? w.team : lastSide);
          break;
        }
        if (e.kind === 'floor') {
          const inside = landsIn(e);
          const side: 1 | -1 = e.z >= 0 ? 1 : -1;
          // out wide, it is out wherever it lands; in the other court the reason is the antenna
          if (w) res = this.make(inside ? 'outside-antenna' : 'out', e.x, e.z, w.team);
          else if (inside) res = { kind: 'in', side, x: e.x, z: e.z, winner: -side as 1 | -1, netTouch: this.netTouch };
          else res = this.make('out', e.x, e.z, lastSide);
          break;
        }
      }
    }
    this.prevZ = p.z;
    this.prevX = p.x;
    this.prevY = p.y;
    if (res) this.disarm();
    return res;
  }

  private make(kind: OutcomeKind, x: number, z: number, faultSide: 1 | -1): Outcome {
    return { kind, side: z >= 0 ? 1 : -1, x, z, winner: -faultSide as 1 | -1, netTouch: this.netTouch };
  }
}

export function outcomeLabel(o: Outcome, attackerSide: 1 | -1): string {
  switch (o.kind) {
    case 'in':
      return o.side === attackerSide ? (o.netTouch ? 'NET' : 'DOWN') : 'KILL';
    case 'out':
      return 'OUT';
    case 'antenna':
      return 'ANTENNA';
    case 'outside-antenna':
      return 'OUT (ANTENNA)';
    case 'under-net':
      return 'UNDER NET';
    case 'their-space':
      return 'IN THEIR SPACE';
    case 'interference':
      return 'INTERFERENCE';
  }
}
