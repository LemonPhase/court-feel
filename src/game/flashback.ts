import { MINI_RALLY, SIM } from '../config';
import type { Snapshot } from './snapshot';

/**
 * The flashback (#62): the rally goes back to a moment the player picks on the slider (X, `Rewind`),
 * whenever they ask (MatusGib, 2026-12-19: as in the F1 games, up to the player and not to what
 * happened). A flat 5 s back on its own key was tried beside it and went: one way back is enough
 * (MatusGib, 2026-12-20). The game is kept every `MINI_RALLY.flashback.every` s (a `Snapshot`) for the
 * last `tape` s, and it can go back to any of those and no further. It runs through the end of a
 * point, whose score comes back with it. What is older than the moment it went back to stays, so a
 * moment picked too late can be put right. Never in the snapshots itself, so going back does not take
 * back the count.
 */
export class Flashback {
  /** how often it was taken since the Mini Rally started (the counter on screen) */
  used = 0;
  /** the slider's pick, until the mode puts it back */
  private asked: number | null = null;
  private shots: { t: number; snap: Snapshot }[] = [];

  /** the game at `now` (sim time): kept when the last one kept is old enough, and the ones too old go */
  keep(now: number, take: (last: Snapshot | null) => Snapshot): void {
    const F = MINI_RALLY.flashback;
    const s = this.shots;
    // (to the nearest step: the clock is a sum of steps, and its rounding must not make one later than the rest)
    if (!s.length || now - s[s.length - 1].t > F.every - 0.5 / SIM.hz) s.push({ t: now, snap: take(s.at(-1)?.snap ?? null) });
    while (now - s[0].t > F.tape) s.shift();
  }

  /** when the game was kept (sim time), oldest first: the moments the slider can go back to */
  moments(): number[] {
    return this.shots.map((s) => s.t);
  }

  /** the slider: go back to the moment kept nearest to `t` */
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
    return { snap, ago: now - t };
  }

  /** the Mini Rally starts: nothing behind it, nothing counted */
  clear(): void {
    this.shots.length = 0;
    this.asked = null;
    this.used = 0;
  }
}
