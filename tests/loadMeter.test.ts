import { describe, expect, it } from 'vitest';
import { LOAD_METER } from '../src/config';
import { LoadMeter } from '../src/app/loadMeter';
import { Rng } from '../src/core/mathx';

// Auto goes by how busy the graphics card is. A reading that is wrong by a third puts a cool machine at
// Low, or runs a warm one flat out.

/** a graphics card that takes `ms` a frame. `timer`: its browser reports the card's own time */
function card(timer: boolean, ms: () => number, clockStep = 0) {
  let t = 0;
  let disjoint = false;
  let waits = 0;
  const answers = new Map<object, { ms: number; at: number }>();
  let open: object | null = null;
  const gl = {
    RGBA: 1,
    UNSIGNED_BYTE: 2,
    QUERY_RESULT: 3,
    QUERY_RESULT_AVAILABLE: 4,
    getExtension: () => (timer ? { TIME_ELAPSED_EXT: 5, GPU_DISJOINT_EXT: 6 } : null),
    createQuery: () => ({}),
    beginQuery: (_: number, q: object) => (open = q),
    endQuery: () => {
      // the answer comes two frames later
      answers.set(open!, { ms: ms(), at: t + 33 });
      open = null;
    },
    getParameter: () => disjoint,
    getQueryParameter: (q: object, what: number) => (what === 4 ? t >= answers.get(q)!.at : answers.get(q)!.ms * 1e6),
    deleteQuery: (q: object) => answers.delete(q),
    // a read waits for the card
    readPixels: () => {
      waits++;
      t += ms();
    },
  };
  const meter = new LoadMeter(gl as unknown as WebGL2RenderingContext, () => (clockStep ? Math.floor(t / clockStep) * clockStep : t));
  const frames = (n: number, calm = true) => {
    for (let i = 0; i < n; i++) {
      meter.begin(calm);
      meter.end();
      t += 1000 / 60 + 0.013 * (i % 7);
    }
  };
  return { meter, frames, waits: () => waits, interrupt: (on: boolean) => (disjoint = on), waiting: () => answers.size };
}

describe('how long the graphics card takes over a frame', () => {
  it('is what the browser reports, where it does', () => {
    const c = card(true, () => 7);
    c.frames(LOAD_METER.every * 3);
    expect(c.meter.ms).toBeNull();
    c.frames(LOAD_METER.every * 20);
    expect(c.meter.ms).toBeCloseTo(7, 5);
  });

  it('is read in play too, where the browser reports it: that holds nothing up', () => {
    const c = card(true, () => 7);
    c.frames(200, false);
    expect(c.meter.ms).toBeCloseTo(7, 5);
  });

  it('is timed where the browser does not say, and only in a calm moment: the page waits for the card', () => {
    const c = card(false, () => 7);
    c.frames(200, false);
    expect(c.meter.ms).toBeNull();
    c.frames(200, true);
    expect(c.meter.ms).toBeCloseTo(7, 5);
  });

  it('...and hardly ever once it is known: waiting on every fourth frame would drop frames all through a menu', () => {
    const c = card(false, () => 7);
    c.frames(LOAD_METER.every * LOAD_METER.least);
    expect(c.waits()).toBe(LOAD_METER.least);
    c.frames(600);
    expect(c.waits() - LOAD_METER.least).toBeLessThanOrEqual(10);
    // a new picture is read afresh
    c.meter.reset();
    c.frames(LOAD_METER.every * LOAD_METER.least);
    expect(c.meter.ms).toBeCloseTo(7, 5);
  });

  it('is right with a clock that ticks once a millisecond (Firefox, Safari)', () => {
    const c = card(false, () => 4.4, 1);
    c.frames(LOAD_METER.every * 200);
    expect(Math.abs(c.meter.ms! - 4.4)).toBeLessThan(0.4);
  });

  it('is not moved by a frame that hitched', () => {
    const rng = new Rng(9);
    const c = card(false, () => (rng.next() < 0.1 ? 60 : 5));
    c.frames(LOAD_METER.every * 100);
    expect(c.meter.ms).toBeCloseTo(5, 1);
  });

  it('forgets a picture that has changed, and drops answers from an interrupted card', () => {
    const c = card(true, () => 7);
    c.frames(200);
    c.meter.reset();
    expect(c.meter.ms).toBeNull();
    expect(c.waiting()).toBe(0);
    c.interrupt(true);
    c.frames(200);
    expect(c.meter.ms).toBeNull();
    c.interrupt(false);
    c.frames(200);
    expect(c.meter.ms).toBeCloseTo(7, 5);
  });
});
