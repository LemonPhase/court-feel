import { describe, expect, it } from 'vitest';
import { FPS_LIMITS, FRAME_PACE } from '../src/config';
import { FramePacer } from '../src/app/framePacer';
import { Rng } from '../src/core/mathx';

// The frame rate limit: a laptop at 120 Hz draws twice the frames it needs, all of it heat. The frames that
// are drawn must stay evenly spaced: 60 uneven frames look worse than 40 even ones.

/** the times of the frames drawn in `sec` seconds on a `hz` screen whose callbacks come up to `late` of a refresh late */
function drawn(hz: number, limit: number, sec = 10, late = 0): number[] {
  const p = new FramePacer();
  const rng = new Rng(3);
  const out: number[] = [];
  for (let i = 0; i < hz * sec; i++) {
    const at = i * (1000 / hz);
    // the first second or two finds the screen's rate
    if (p.due(at + rng.next() * late * (1000 / hz), limit) && i > 2 * FRAME_PACE.gaps) out.push(at);
  }
  return out;
}
const gaps = (t: number[]) => new Set(t.slice(1).map((v, i) => (v - t[i]).toFixed(3)));
const fps = (t: number[]) => (1000 * (t.length - 1)) / (t[t.length - 1] - t[0]);

describe('the frame rate limit', () => {
  it('draws the limit on a screen it divides, and the nearest even rate on one it does not', () => {
    const cases: [hz: number, limit: number, fps: number][] = [
      [60, 60, 60],
      [120, 60, 60],
      [240, 60, 60],
      [120, 30, 30],
      [60, 30, 30],
      [240, 120, 120],
      // 144 Hz: every second refresh. Every third would be 48
      [144, 60, 72],
      [144, 120, 144],
      // a screen slower than the limit draws every refresh
      [60, 120, 60],
      [50, 60, 50],
      [59.94, 60, 59.94],
      [119.88, 60, 59.94],
    ];
    for (const [hz, limit, want] of cases) expect(fps(drawn(hz, limit)), `${hz} Hz at ${limit}`).toBeCloseTo(want, 1);
  });

  it('spaces the frames evenly, even when the callbacks come late', () => {
    for (const hz of [60, 120, 144, 240])
      for (const limit of [30, 60, 120])
        for (const late of [0, 0.3]) expect(gaps(drawn(hz, limit, 10, late)).size, `${hz} Hz at ${limit}, ${late} late`).toBe(1);
  });

  it('Unlimited draws every refresh', () => {
    expect(drawn(120, FPS_LIMITS.unlimited, 5, 0.3).length).toBe(120 * 5 - 2 * FRAME_PACE.gaps - 1);
  });

  it('never holds a frame back on a machine slower than the limit', () => {
    const p = new FramePacer();
    for (let t = 0; t < 20_000; t += 45) expect(p.due(t, 60)).toBe(true);
  });

  it('a tab that was in the background is not a slow screen', () => {
    const p = new FramePacer();
    let t = 0;
    const at120 = (n: number) => Array.from({ length: n }, () => p.due((t += 1000 / 120), 60)).filter(Boolean).length;
    at120(3 * FRAME_PACE.gaps);
    // five minutes behind another tab, where the browser calls once a second
    for (let i = 0; i < 300; i++) p.due((t += 1000), 60);
    // back in front: still every second refresh, from the first
    expect(at120(60)).toBe(30);
  });
});
