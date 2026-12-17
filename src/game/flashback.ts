import type { Touch, TouchKind } from './ballEntity';
import type { Snapshot } from './snapshot';

/** a touch of the rally, as where it can be taken again from needs it */
export interface RallyTouch {
  side: 1 | -1 | 0;
  kind: TouchKind;
}

/**
 * Where a ball taken again goes back to (an index into the rally's touches, oldest first). Your first
 * ball (a pass, a dig, a block, or one that was yours and dropped): the touch of theirs that sent it,
 * and on an attack their set before it, so you read the hitter; on a serve the serve. A ball you set
 * or attack: our first touch, so the setter's call and your whole run come again (#62).
 */
export function backTo(touches: readonly RallyTouch[], firstBall: boolean): number {
  let k = touches.length - 1;
  while (k >= 0 && touches[k].side !== -1) k--;
  if (k < 0) return 0;
  if (!firstBall) return Math.min(k + 1, touches.length - 1);
  const attack = touches[k].kind === 'spike' || touches[k].kind === 'tip';
  return attack && k > 0 && touches[k - 1].side === -1 ? k - 1 : k;
}

/**
 * Take that ball again (#62): when a rally ends on your own mistake the point banner offers it, and
 * the rally goes back to the start of that play (`backTo`) with the point taken back: the same ball
 * comes, until you do something different. The game is kept at every touch of the live rally (a
 * `Snapshot`), and only for this rally. Offered at every level, as often as you like; `used` counts
 * the balls taken again since the Mini Rally started. Kept by reference in the snapshots, so going
 * back does not take back the count or the touches kept.
 */
export class Flashback {
  /** the balls taken again so far (the counter on screen) */
  used = 0;
  /** where the offer on the banner goes back to, while it is up */
  offer: Snapshot | null = null;
  private shots: { touch: Touch; snap: Snapshot }[] = [];

  /** the live rally's last touch: a new one keeps the game as it is now */
  see(touch: Touch | null, take: () => Snapshot): void {
    if (!touch || touch === this.shots[this.shots.length - 1]?.touch) return;
    this.shots.push({ touch, snap: take() });
  }

  /** your mistake ended the rally: offer to go back to the start of that play */
  offerBack(firstBall: boolean): void {
    if (!this.shots.length) return;
    this.offer =
      this.shots[
        backTo(
          this.shots.map((s) => s.touch),
          firstBall,
        )
      ].snap;
  }

  /**
   * The offer is taken: the snapshot to put back. The touches after it go (they are played again),
   * and the one it was kept on stays the last, so it is not kept twice.
   */
  take(): Snapshot | null {
    const snap = this.offer;
    if (!snap) return null;
    this.offer = null;
    this.used++;
    this.shots.length = this.shots.findIndex((s) => s.snap === snap) + 1;
    return snap;
  }

  /** a new rally (or the offer passed): nothing to go back to */
  clear(): void {
    this.shots.length = 0;
    this.offer = null;
  }
}
