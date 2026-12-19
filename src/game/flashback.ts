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
 *
 * The slider (X) goes to any moment of the last `tape` s instead (`ask`). What is older than the moment
 * it went back to stays, so a moment picked too late can be put right; Z's furthest back is wherever
 * the last flashback landed, either kind.
 */
export class Flashback {
  /** how often it was taken since the Mini Rally started (the counter on screen) */
  used = 0;
  /** the last flashback landed here: Z never goes further back */
  private floor = -Infinity;
  /** the slider's pick, until the next step puts it back */
  private asked: number | null = null;
  private shots: { t: number; snap: Snapshot }[] = [];

  /** the game at `now` (sim time): kept when the last one kept is old enough, and the ones too old go */
  keep(now: number, take: () => Snapshot): void {
    const F = MINI_RALLY.flashback;
    const s = this.shots;
    // (to the nearest step: the clock is a sum of steps, and its rounding must not make one later than the rest)
    if (!s.length || now - s[s.length - 1].t > F.every - 0.5 / SIM.hz) s.push({ t: now, snap: take() });
    while (now - s[0].t > F.tape) s.shift();
  }

  /**
   * Back `back` seconds, or to the oldest moment kept when there is less behind you: the snapshot to
   * put back and how far that is (s). Null: nothing behind you yet.
   */
  take(now: number): { snap: Snapshot; ago: number } | null {
    const F = MINI_RALLY.flashback;
    const want = Math.max(now - F.back, this.floor);
    const first = this.shots.findIndex((s) => s.t >= want);
    if (first < 0 || now - this.shots[first].t < F.every) return null;
    return this.land(now, first);
  }

  /** when the game was kept (sim time), oldest first: the moments the slider can go back to */
  moments(): number[] {
    return this.shots.map((s) => s.t);
  }

  /** the slider: go back to the moment kept nearest to `t`, at the next step */
  ask(t: number): void {
    this.asked = t;
  }

  /** the moment the slider asked for, once (null: none) */
  takeAsked(now: number): { snap: Snapshot; ago: number } | null {
    const t = this.asked;
    this.asked = null;
    if (t === null || !this.shots.length) return null;
    const off = (i: number) => Math.abs(this.shots[i].t - t);
    return this.land(
      now,
      this.shots.reduce((best, _, i) => (off(i) < off(best) ? i : best), 0),
    );
  }

  /** the game goes back to shot `i`: what came after it never was */
  private land(now: number, i: number): { snap: Snapshot; ago: number } {
    this.shots.length = i + 1;
    this.used++;
    const { t, snap } = this.shots[i];
    this.floor = t;
    return { snap, ago: now - t };
  }

  /** the Mini Rally starts: nothing behind it, nothing counted */
  clear(): void {
    this.shots.length = 0;
    this.floor = -Infinity;
    this.asked = null;
    this.used = 0;
  }
}
