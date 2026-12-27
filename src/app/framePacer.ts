import { FRAME_PACE } from '../config';

/** a screen's rate until it has been measured */
const USUAL_HZ = 60;

/**
 * Which screen refreshes the game draws on, so that it draws no more frames a second than the player's
 * limit (`FPS_LIMITS`). It draws every nth refresh, so frames stay evenly spaced: a timer of its own would
 * drift against the screen, and now and then hold a frame for one refresh more than its neighbours.
 */
export class FramePacer {
  private last = -Infinity;
  private drawn = -Infinity;
  private readonly gaps: number[] = [];
  /** the time between two refreshes (ms) */
  private interval = 1000 / USUAL_HZ;

  /** the screen refreshes at `now` (ms): draw on it? `limit`: the most frames a second (Infinity: every refresh) */
  due(now: number, limit: number): boolean {
    this.measure(now - this.last);
    this.last = now;
    // half a refresh of slack: a late or early callback still counts as the refresh it belongs to
    if (now - this.drawn < (this.every(limit) - 0.5) * this.interval) return false;
    this.drawn = now;
    return true;
  }

  /** the frames a second that `limit` comes to on this screen */
  rate(limit: number): number {
    return 1000 / this.interval / this.every(limit);
  }

  private measure(gap: number): void {
    if (gap <= 0 || gap > FRAME_PACE.longestGapMs) return;
    this.gaps.push(gap);
    if (this.gaps.length < FRAME_PACE.gaps) return;
    this.gaps.sort((a, b) => a - b);
    const middle = this.gaps[this.gaps.length >> 1];
    // the same screen measured again: every 4th refresh one second and every 5th the next would be uneven
    if (Math.abs(middle / this.interval - 1) > FRAME_PACE.same) this.interval = middle;
    this.gaps.length = 0;
  }

  private every(limit: number): number {
    return Math.max(1, Math.floor(1000 / this.interval / limit + FRAME_PACE.give));
  }
}
