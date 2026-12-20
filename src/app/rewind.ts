import { FX } from '../config';
import { clamp, clamp01, damp, lerp } from '../core/mathx';
import { isStop, type TapeMark } from '../fx/tapeMarks';
import type { Pace } from './pace';

/** how the tape plays by itself: slow motion, as fast as it was, fast forward (`FX.rewind.watch`) */
export type Watch = 'slow' | 'real' | 'fast';

/** what the player's hands do to the tape this frame */
export interface TapeHands {
  /** held: run it back, run it forward */
  back: boolean;
  forward: boolean;
  /** dragged by this much (s of tape); and held down, moving or not: it stands still under a hand */
  drag: number;
  grip: boolean;
  /** a tap on the track: go to this moment */
  seek: number | null;
  /** to the touch before, to the touch after */
  prev: boolean;
  next: boolean;
  /** watch it at this speed; pressed for the speed it plays at, it stops */
  watch: Watch | null;
  /** play on from here; back to now */
  play: boolean;
  close: boolean;
}

/**
 * The rewind slider (#62), as in the F1 games: the play stops where you press it, you run the last
 * seconds back and forward to the moment you want, and play on from there. This is the tape and the
 * hands on it, with no picture and no simulation: the game shows what is at `cursor`, and puts itself
 * back there when `step` says `play`.
 *
 * It opens at now and goes nowhere by itself (players of F1 25 dislike that it jumps to the far end).
 * It can be watched as it happened, in slow motion or fast, and it goes on playing after your hands
 * move it: run it back a little and it plays from there.
 * The game can only go back to the moments it was kept at (every `MINI_RALLY.flashback.every` s), so a
 * tape let go settles on the nearest: what is on the screen is exactly where you come back.
 */
export class Rewind {
  /** choosing the moment, or chosen: waiting for your hands to be on the keys */
  phase: 'off' | 'scrub' | 'ready' = 'off';
  /** the moment shown (sim time), and the ends of the tape */
  cursor = 0;
  from = 0;
  now = 0;
  marks: readonly TapeMark[] = [];
  /** how far through the wait for your hands (0..1) */
  readied = 0;
  /** the speed the tape plays at by itself (null: it stands) */
  watching: Watch | null = null;
  private moments: readonly number[] = [];
  /** where the tape is going by itself (null: it is in your hands) */
  private goal: number | null = null;
  /** going back to now, to close */
  private closing = false;
  private heldS = 0;

  get active(): boolean {
    return this.phase !== 'off';
  }

  /** stop the tape at `now`. `moments`: when the game was kept, oldest first. False: nothing to go back to */
  open(now: number, moments: readonly number[], marks: readonly TapeMark[]): boolean {
    if (!moments.length || moments[0] >= now) return false;
    this.phase = 'scrub';
    this.from = moments[0];
    this.now = this.cursor = now;
    this.moments = moments.slice();
    this.marks = marks;
    this.goal = null;
    this.watching = null;
    this.closing = false;
    this.heldS = 0;
    this.readied = 0;
    return true;
  }

  /** leave it at once, where the game stands */
  shut(): void {
    this.phase = 'off';
  }

  /** a frame with the tape: `play` the game goes back to `cursor`, `close` it goes on from now */
  step(dt: number, h: TapeHands): 'play' | 'close' | null {
    const R = FX.rewind;
    if (this.closing) {
      this.cursor = Math.min(this.now, this.cursor + (this.now - this.cursor) * damp(R.glide, dt) + R.slow * dt);
      if (this.now - this.cursor > 0.02) return null;
      this.cursor = this.now;
      this.phase = 'off';
      return 'close';
    }
    // X goes back to now from anywhere, while it waits for your hands too: one press, as the key says
    if (h.close) {
      this.phase = 'scrub';
      this.readied = 0;
      this.closing = true;
      return null;
    }
    const dir = (h.forward ? 1 : 0) - (h.back ? 1 : 0);
    const moved = dir !== 0 || h.drag !== 0 || h.seek !== null || h.prev || h.next;
    if (this.phase === 'ready') {
      // (moving the tape while it waits: you are choosing again)
      if (moved) this.phase = 'scrub';
      else {
        this.glide(dt);
        this.readied = clamp01(this.readied + dt / R.ready);
        if (this.readied < 1) return null;
        this.phase = 'off';
        return 'play';
      }
    }
    this.readied = 0;

    if (h.watch) {
      this.watching = h.watch === this.watching ? null : h.watch;
      // (with nothing after it to watch: from the start, as any player does)
      if (this.watching && this.now - (this.goal ?? this.cursor) < 0.02) this.goal = this.from;
    }
    if (h.seek !== null) this.goal = this.settle(h.seek);
    else if (h.prev || h.next) this.goal = this.stop(this.goal ?? this.cursor, h.next);
    else if (dir || h.drag) {
      this.heldS = dir ? this.heldS + dt : 0;
      const speed = lerp(R.slow, R.fast, clamp01(this.heldS / R.speedUp));
      this.cursor = clamp(this.cursor + dir * speed * dt + h.drag, this.from, this.now);
      this.goal = null;
      return null;
    }
    this.heldS = 0;
    if (this.watching && !h.play) {
      // (first to where it was sent, then on from there)
      if (this.goal !== null) {
        this.glide(dt);
        if (this.cursor !== this.goal) return null;
        this.goal = null;
      }
      if (h.grip) return null;
      this.cursor = Math.min(this.now, this.cursor + R.watch[this.watching] * dt);
      if (this.cursor === this.now) this.watching = null;
      return null;
    }
    this.goal ??= this.settle(this.cursor);
    if (h.play) {
      this.watching = null;
      if (this.goal === this.now) this.closing = true;
      else this.phase = 'ready';
      return null;
    }
    this.glide(dt);
    return null;
  }

  private glide(dt: number): void {
    const goal = this.goal!;
    this.cursor = Math.abs(goal - this.cursor) < 0.004 ? goal : lerp(this.cursor, goal, damp(FX.rewind.glide, dt));
  }

  /** the moment nearest to `t` that the game can go back to (or now) */
  private settle(t: number): number {
    let best = this.now;
    for (const m of this.moments) if (Math.abs(m - t) < Math.abs(best - t)) best = m;
    return best;
  }

  /**
   * The next touch from `t`, that way: a run-in before it (`FX.rewind.runIn`), on a kept moment. Past
   * the last one, now; before the first, the start of the tape.
   */
  private stop(t: number, forward: boolean): number {
    const stops = this.marks.filter(isStop).map((m) => {
      const until = m.t - FX.rewind.runIn;
      return this.moments.reduce((best, k) => (k <= until + 1e-6 ? k : best), this.from);
    });
    if (forward) return stops.find((s) => s > t + 0.01) ?? this.now;
    return stops.reverse().find((s) => s < t - 0.01) ?? this.from;
  }
}

/** what the game does as the slider gives the play back */
export interface HandBack {
  /** the play's clock: going back to now leaves it as it was */
  pace: Pace;
  /** the presses made on the slider were the slider's */
  clearEdges(): void;
  /** a button held when the play stopped and up now was let go */
  putBack(): void;
  /** the game goes back to `t` and plays on from it (a flashback, which comes in slowly: `Pace.comeBack`) */
  playFrom(t: number): void;
}

/**
 * The slider is done (`Rewind.step` said which): `play` goes back to the moment on the screen,
 * `close` goes on from now. Back to now is going nowhere, so the play goes on at full speed, with no
 * stand-still and no run-up: the slow start is a flashback's, for the picture you come back to.
 * Turned down: the same slow start after X, X, which stalled the rally you were in for half a second
 * when X was pressed by mistake.
 */
export function handBack(did: 'play' | 'close', cursor: number, g: HandBack): void {
  if (did === 'play') {
    g.playFrom(cursor);
    return;
  }
  g.clearEdges();
  g.putBack();
}
