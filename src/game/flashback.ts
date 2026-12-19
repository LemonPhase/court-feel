import { MINI_RALLY, SIM } from '../config';
import type { Snapshot } from './snapshot';

/**
 * The flashback (#62): the rally goes a flat `MINI_RALLY.flashback.back` seconds back, whenever the
 * player asks (MatusGib, 2026-12-19: as in the F1 games, up to the player and not to what happened;
 * it was offered only after your own mistake, back to the start of that play). The game is kept
 * every `every` s (a `Snapshot`), as far back as it can go and no further: the moment a flashback
 * lands on is the oldest there is, so asking again and again never digs deeper. It runs through the
 * end of a point, whose score comes back with it. Never in the snapshots itself, so going back does
 * not take back the count.
 */
export class Flashback {
  /** how often it was taken since the Mini Rally started (the counter on screen) */
  used = 0;
  private shots: { t: number; snap: Snapshot }[] = [];

  /** the game at `now` (sim time): kept when the last one kept is old enough, and the ones too old go */
  keep(now: number, take: () => Snapshot): void {
    const F = MINI_RALLY.flashback;
    const s = this.shots;
    // (to the nearest step: the clock is a sum of steps, and its rounding must not make one later than the rest)
    if (!s.length || now - s[s.length - 1].t > F.every - 0.5 / SIM.hz) s.push({ t: now, snap: take() });
    while (now - s[0].t > F.back) s.shift();
  }

  /**
   * Back `back` seconds, or to the oldest moment kept when there is less behind you: the snapshot to
   * put back and how far that is (s). Null: nothing behind you yet.
   */
  take(now: number): { snap: Snapshot; ago: number } | null {
    const first = this.shots[0];
    if (!first || now - first.t < MINI_RALLY.flashback.every) return null;
    this.shots.length = 1;
    this.used++;
    return { snap: first.snap, ago: now - first.t };
  }

  /** the Mini Rally starts: nothing behind it, nothing counted */
  clear(): void {
    this.shots.length = 0;
    this.used = 0;
  }
}
