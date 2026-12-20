import { describe, expect, it } from 'vitest';
import { FX, MINI_RALLY } from '../src/config';
import { Pace, type PaceFacts } from '../src/app/pace';
import { handBack, Rewind, type HandBack, type TapeHands } from '../src/app/rewind';
import { momentLine, scoreAt, type TapeMark } from '../src/fx/tapeMarks';
import { times } from '../src/ui/rewindBar';

const FRAME = 1 / 60;
const { every, tape } = MINI_RALLY.flashback;
const NOW = 50;
const hands = (o: Partial<TapeHands> = {}): TapeHands => ({
  back: false,
  forward: false,
  drag: 0,
  grip: false,
  seek: null,
  prev: false,
  next: false,
  watch: null,
  play: false,
  close: false,
  ...o,
});
const touch = (t: number, kind: TapeMark['kind'], who: TapeMark['who'], grade: TapeMark['grade'] = null): TapeMark => ({
  t,
  kind,
  who,
  grade,
  won: false,
  score: null,
});
const MARKS = [touch(42, 'serve', 'them'), touch(44, 'pass', 'us'), touch(45.5, 'set', 'us'), touch(47, 'spike', 'you', 'Late')];
const MOMENTS = Array.from({ length: tape / every }, (_, i) => NOW - 0.1 - (tape / every - 1 - i) * every);

function opened(marks = MARKS): Rewind {
  const r = new Rewind();
  expect(r.open(NOW, MOMENTS, marks)).toBe(true);
  return r;
}
/** hold these hands for `s` seconds; what came of it */
function hold(r: Rewind, s: number, h: Partial<TapeHands> = {}): string | null {
  let out: string | null = null;
  for (let f = 0; f < Math.round(s / FRAME); f++) out = r.step(FRAME, hands(h)) ?? out;
  return out;
}
const kept = (t: number) => MOMENTS.some((m) => Math.abs(m - t) < 1e-6);

describe('the rewind slider (#62)', () => {
  it('opens where you are: the play stops on the moment you pressed it, and nothing has moved', () => {
    const r = opened();
    expect(r.cursor).toBe(NOW);
    hold(r, 2);
    expect(r.cursor).toBe(NOW);
  });

  it('does not open with nothing behind you', () => {
    const r = new Rewind();
    expect(r.open(NOW, [], [])).toBe(false);
    expect(r.active).toBe(false);
  });

  it('holding back runs the tape back, slowly at first and faster the longer you hold; forward runs it forward', () => {
    const r = opened();
    hold(r, 0.25, { back: true });
    const first = NOW - r.cursor;
    hold(r, 0.25, { back: true });
    const second = NOW - first - r.cursor;
    expect(first).toBeGreaterThan(0.2);
    expect(second).toBeGreaterThan(first * 1.3);
    const at = r.cursor;
    hold(r, 0.1, { forward: true });
    expect(r.cursor).toBeGreaterThan(at);
  });

  it('stays between the oldest moment kept and now', () => {
    const r = opened();
    hold(r, 10, { back: true });
    expect(r.cursor).toBeCloseTo(MOMENTS[0], 6);
    hold(r, 10, { forward: true });
    expect(r.cursor).toBeCloseTo(NOW, 6);
  });

  it('let go, it settles on a moment the game was kept at: what you see is exactly where you come back', () => {
    const r = opened();
    for (const s of [0.31, 0.2, 0.47]) {
      hold(r, s, { back: true });
      hold(r, 0.6);
      expect(kept(r.cursor)).toBe(true);
    }
    hold(r, 0.1, { drag: -0.013 });
    hold(r, 0.6);
    expect(kept(r.cursor)).toBe(true);
  });

  it('from touch to touch: it stops a run-in before each, so you come back in time to play it', () => {
    const r = opened();
    const at: number[] = [];
    for (let i = 0; i < 4; i++) {
      r.step(FRAME, hands({ prev: true }));
      hold(r, 0.8);
      at.push(r.cursor);
    }
    [...MARKS].reverse().forEach((m, i) => {
      expect(m.t - at[i], m.kind).toBeGreaterThanOrEqual(FX.rewind.runIn - 1e-6);
      expect(m.t - at[i], m.kind).toBeLessThan(FX.rewind.runIn + every + 1e-6);
      expect(kept(at[i])).toBe(true);
    });
    r.step(FRAME, hands({ next: true }));
    hold(r, 0.8);
    expect(r.cursor).toBeCloseTo(at[2], 6);
    // (past the last touch: back to now)
    for (let i = 0; i < 3; i++) r.step(FRAME, hands({ next: true }));
    hold(r, 0.8);
    expect(r.cursor).toBeCloseTo(NOW, 6);
  });

  it('two quick presses go two touches back, not one', () => {
    const r = opened();
    r.step(FRAME, hands({ prev: true }));
    r.step(FRAME, hands({ prev: true }));
    hold(r, 0.8);
    expect(45.5 - r.cursor).toBeGreaterThanOrEqual(FX.rewind.runIn - 1e-6);
    expect(45.5 - r.cursor).toBeLessThan(FX.rewind.runIn + every + 1e-6);
  });

  it('play waits a moment for your hands, then goes to the moment shown', () => {
    const r = opened();
    r.step(FRAME, hands({ prev: true }));
    hold(r, 0.8);
    const at = r.cursor;
    expect(r.step(FRAME, hands({ play: true }))).toBe(null);
    expect(r.phase).toBe('ready');
    expect(hold(r, FX.rewind.ready - 0.1)).toBe(null);
    expect(hold(r, 0.2)).toBe('play');
    expect(r.cursor).toBeCloseTo(at, 6);
    expect(r.active).toBe(false);
  });

  /** a moment picked, Space pressed: it waits for your hands */
  const waiting = () => {
    const r = opened();
    r.step(FRAME, hands({ prev: true }));
    hold(r, 0.8);
    r.step(FRAME, hands({ play: true }));
    expect(r.phase).toBe('ready');
    return r;
  };

  it('X while it waits goes straight back to now, as X does at any time: no second X, nothing taken back', () => {
    const r = waiting();
    r.step(FRAME, hands({ close: true }));
    expect(hold(r, 0.5)).toBe('close');
    expect(r.cursor).toBe(NOW);
    expect(r.active).toBe(false);
  });

  it('moving the tape while it waits (A, D, a drag, a tap on the track, Q, E) goes back to choosing', () => {
    for (const h of [
      { back: true },
      { forward: true },
      { drag: -0.5 },
      { seek: 45 },
      { prev: true },
      { next: true },
    ] as Partial<TapeHands>[]) {
      const r = waiting();
      r.step(FRAME, hands(h));
      expect(r.phase, JSON.stringify(h)).toBe('scrub');
      expect(hold(r, 2), JSON.stringify(h)).toBe(null);
    }
  });

  it('closing runs the tape back to now, quickly, and the rally goes on as if you had never opened it', () => {
    const r = opened();
    hold(r, 4, { back: true });
    r.step(FRAME, hands({ close: true }));
    expect(hold(r, 0.5)).toBe('close');
    expect(r.cursor).toBe(NOW);
  });

  it('play with the tape at now is closing it: nothing is taken back', () => {
    const r = opened();
    r.step(FRAME, hands({ play: true }));
    expect(hold(r, 0.5)).toBe('close');
  });

  it('a tap on the track goes there', () => {
    const r = opened();
    r.step(FRAME, hands({ seek: 45 }));
    hold(r, 0.8);
    expect(Math.abs(r.cursor - 45)).toBeLessThanOrEqual(every / 2 + 1e-6);
  });
});

describe('watching the tape (#62)', () => {
  const { slow, real, fast } = FX.rewind.watch;
  /** the tape 6 s back, standing */
  const back = () => {
    const r = opened();
    r.step(FRAME, hands({ seek: NOW - 6 }));
    hold(r, 0.8);
    return r;
  };

  it('plays at the speed it happened, in slow motion and fast, by itself', () => {
    for (const [watch, speed] of [
      ['real', real],
      ['slow', slow],
      ['fast', fast],
    ] as const) {
      const r = back();
      const at = r.cursor;
      r.step(FRAME, hands({ watch }));
      hold(r, 1 - FRAME);
      expect(r.cursor - at, watch).toBeCloseTo(speed, 2);
    }
    expect(real).toBe(1);
    expect(slow).toBeLessThan(real);
    expect(fast).toBeGreaterThan(real);
  });

  it('the key of the speed it plays at stops it, on a moment you can play from; another changes the speed', () => {
    const r = back();
    r.step(FRAME, hands({ watch: 'real' }));
    hold(r, 0.6);
    r.step(FRAME, hands({ watch: 'slow' }));
    expect(r.watching).toBe('slow');
    r.step(FRAME, hands({ watch: 'slow' }));
    expect(r.watching).toBe(null);
    hold(r, 0.6);
    expect(kept(r.cursor)).toBe(true);
    const at = r.cursor;
    hold(r, 1);
    expect(r.cursor).toBe(at);
  });

  it('goes on playing after you run it back, jump to a touch or drag it, and stands still under your hand', () => {
    const r = back();
    r.step(FRAME, hands({ watch: 'real' }));
    hold(r, 0.5, { back: true });
    let at = r.cursor;
    hold(r, 0.5);
    expect(r.cursor - at).toBeCloseTo(0.5, 2);
    r.step(FRAME, hands({ next: true }));
    hold(r, 1.5);
    expect(r.watching).toBe('real');
    at = r.cursor;
    hold(r, 0.5, { grip: true });
    expect(r.cursor).toBe(at);
    hold(r, 0.5);
    expect(r.cursor - at).toBeCloseTo(0.5, 2);
  });

  it('stops at now, and from now it starts at the beginning', () => {
    const r = back();
    r.step(FRAME, hands({ watch: 'fast' }));
    expect(hold(r, 6)).toBe(null);
    expect(r.cursor).toBe(NOW);
    expect(r.watching).toBe(null);
    r.step(FRAME, hands({ watch: 'real' }));
    hold(r, 1.5);
    expect(r.cursor).toBeGreaterThan(MOMENTS[0] + 0.5);
    expect(r.cursor).toBeLessThan(MOMENTS[0] + 1.6);
  });

  it('play while you watch: you come back at the moment you pressed it, to a quarter of a second', () => {
    const r = back();
    r.step(FRAME, hands({ watch: 'real' }));
    hold(r, 1.37);
    const at = r.cursor;
    r.step(FRAME, hands({ play: true }));
    expect(r.phase).toBe('ready');
    expect(hold(r, FX.rewind.ready + 0.1)).toBe('play');
    expect(Math.abs(r.cursor - at)).toBeLessThanOrEqual(every / 2 + 1e-6);
    expect(kept(r.cursor)).toBe(true);
  });
});

describe('the words over the track', () => {
  it('say what comes next, in a volleyball player’s words', () => {
    expect(momentLine(MARKS, 46, NOW)).toBe('1.0 s before your spike');
    expect(momentLine(MARKS, 43.4, NOW)).toBe('0.6 s before our pass');
    expect(momentLine(MARKS, 41, NOW)).toBe('1.0 s before their serve');
    expect(momentLine(MARKS, 48, NOW)).toBe('1.0 s after your spike');
    const down = touch(47.6, 'down', null);
    expect(momentLine([...MARKS, down], 47.1, NOW)).toBe('0.5 s before the ball lands');
    expect(momentLine([...MARKS, down], 48.6, NOW)).toBe('1.0 s after the ball landed');
    expect(momentLine(MARKS, NOW, NOW)).toBe('Now');
    expect(momentLine([], 45, NOW)).toBe('Between points');
  });

  it('the score only when a point would be taken back', () => {
    const point: TapeMark = { t: 47.5, kind: 'point', who: 'them', grade: null, won: false, score: [4, 7] };
    expect(scoreAt([...MARKS, point], 46)).toEqual([4, 6]);
    expect(scoreAt([...MARKS, point], 48)).toBe(null);
    expect(scoreAt(MARKS, 46)).toBe(null);
  });
});

describe('the slider’s speeds, as its buttons say them (#62)', () => {
  it('a plain fraction under 1 as a fraction, any other speed as a number: whatever `FX.rewind.watch` is tuned to', () => {
    expect([0.25, 0.5, 1 / 3, 0.75, 0.3, 0.125].map(times)).toEqual([
      '\u00bc\u00d7',
      '\u00bd\u00d7',
      '\u2153\u00d7',
      '\u00be\u00d7',
      '3/10\u00d7',
      '\u215b\u00d7',
    ]);
    expect([1, 2, 1.5, 0.37, 4].map(times)).toEqual(['1\u00d7', '2\u00d7', '1.5\u00d7', '0.37\u00d7', '4\u00d7']);
  });
});

describe('the play given back by the slider (#62)', () => {
  const PLAIN: PaceFacts = { wheelOpen: false, swing: null, set: null, lesson: { scale: 1, snap: false } };
  /** the game's side of it: the real clock, and what else it was asked to do */
  const game = () => {
    const did: string[] = [];
    const g: HandBack = {
      pace: new Pace(),
      clearEdges: () => did.push('clearEdges'),
      putBack: () => did.push('putBack'),
      playFrom: (t) => did.push(`playFrom ${t}`),
    };
    return { g, did };
  };

  it('X back to now goes on at full speed from the very first frame: no stand-still, no run-up, you went nowhere', () => {
    const r = opened();
    hold(r, 2, { back: true });
    r.step(FRAME, hands({ close: true }));
    expect(hold(r, 1)).toBe('close');
    const { g, did } = game();
    handBack('close', r.cursor, g);
    // (a button let go while it stood is let go; what was pressed on the slider was the slider's)
    expect(did).toEqual(['clearEdges', 'putBack']);
    expect(g.pace.simSeconds(FRAME, PLAIN)).toBe(FRAME);
    let played = FRAME;
    for (let f = 1; f < 60; f++) played += g.pace.simSeconds(FRAME, PLAIN);
    expect(played).toBeCloseTo(1, 12);
  });

  it('a moment picked: the game goes back there, and the flashback brings the play in (not this)', () => {
    const r = opened();
    r.step(FRAME, hands({ prev: true }));
    hold(r, 0.8);
    r.step(FRAME, hands({ play: true }));
    expect(hold(r, FX.rewind.ready + 0.1)).toBe('play');
    const { g, did } = game();
    handBack('play', r.cursor, g);
    expect(did).toEqual([`playFrom ${r.cursor}`]);
  });
});
