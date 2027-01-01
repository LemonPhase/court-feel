import { describe, expect, it } from 'vitest';
import { BALL } from '../src/config';
import { Rng } from '../src/core/mathx';
import { aeroAccel, makeBall, R, type V3 } from '../src/physics/ball';
import { fanRange, flyFor, flyUntilY, shotFan, solveSpeedToFloor } from '../src/physics/solve';

const H = 1 / 240;
const v3 = (): V3 => ({ x: 0, y: 0, z: 0 });

/** the ball's own air, a step at a time: what the solvers' written-out flight has to be */
function flown(p: V3, v: V3, w: V3, T: number, floor = -Infinity): { t: number; at: V3; top: number } {
  const s = makeBall();
  Object.assign(s.p, p);
  Object.assign(s.v, v);
  Object.assign(s.w, w);
  const a = v3();
  let t = 0;
  let top = p.y;
  const whole = floor > -Infinity;
  while (whole ? t < T : t < T - 1e-12) {
    const h = whole ? H : Math.min(H, T - t);
    const was = { ...s.p };
    aeroAccel(s, a);
    for (const k of ['x', 'y', 'z'] as const) {
      s.v[k] += a[k] * h;
      s.p[k] += s.v[k] * h;
      s.w[k] *= Math.exp(-h / BALL.spinDecayTime);
    }
    t += h;
    top = Math.max(top, s.p.y);
    if (s.v.y < 0 && s.p.y <= floor) {
      const f = (was.y - floor) / (was.y - s.p.y || 1);
      return { t: t - H + f * H, at: { x: was.x + (s.p.x - was.x) * f, y: floor, z: was.z + (s.p.z - was.z) * f }, top };
    }
  }
  return { t: T, at: { ...s.p }, top };
}

describe("a planner's ball flies as the real one does", () => {
  it('to the last bit: hits, sets and serves, with any spin or none, one after the other', () => {
    const rng = new Rng(11);
    const at = (lo: number, hi: number) => lo + (hi - lo) * rng.next();
    const out = v3();
    let w = v3();
    for (let i = 0; i < 300; i++) {
      const p = { x: at(-4, 4), y: at(0.3, 3.5), z: at(-9, 9) };
      const v = { x: at(-12, 12), y: at(-14, 11), z: at(-30, 30) };
      // (two flights with the same spin, as a solver's are, now and then none, and a third with one side of it another)
      if (i % 3 === 0) w = i % 9 === 0 ? v3() : { x: at(-60, 60), y: at(-20, 20), z: at(-20, 20) };
      if (i % 3 === 2) w = { ...w, [['x', 'y', 'z'][((i % 9) / 3) | 0]!]: at(-20, 20) };
      const T = at(0.05, 2);
      const a = flown(p, v, w, T);
      expect([flyFor(p, v, w, T, out), { ...out }]).toEqual([a.top, a.at]);
      const b = flown(p, v, w, 4, R);
      expect([flyUntilY(p, v, w, R, out), { ...out }]).toEqual([b.t, b.at]);
    }
  });
});

describe('aiming a hit', () => {
  it('lands on its target to a thousandth of a millimetre, or as near as that speed gets', () => {
    const rng = new Rng(3);
    const at = (lo: number, hi: number) => lo + (hi - lo) * rng.next();
    const [v, w, land, far] = [v3(), v3(), v3(), v3()];
    let on = 0;
    for (let i = 0; i < 300; i++) {
      const from = { x: at(-4, 4), y: at(2.2, 3.7), z: at(0.3, 9) };
      const to = { x: at(-4.2, 4.2), y: R, z: at(-9, -1) };
      const speed = at(9, 33);
      const th = solveSpeedToFloor(from, to.x, to.z, speed, at(0, 70), v, w, land);
      // (what it says is where that hit comes down)
      flyUntilY(from, v, w, R, far, 5);
      expect(land).toEqual(far);
      if (th < 0.62) on++;
      if (th < 0.62) expect(Math.hypot(land.x - to.x, land.z - to.z), `${i}`).toBeLessThan(1e-6);
      else expect(Math.hypot(land.x - from.x, land.z - from.z)).toBeLessThan(Math.hypot(to.x - from.x, to.z - from.z));
    }
    expect(on).toBeGreaterThan(200);
  });

  it('is the angle that halving the whole range 26 times comes to, whether or not it is told where to look first', () => {
    const rng = new Rng(4);
    const at = (lo: number, hi: number) => lo + (hi - lo) * rng.next();
    const [v, w, land, far] = [v3(), v3(), v3(), v3()];
    for (let i = 0; i < 150; i++) {
      const from = { x: 0, y: at(2.2, 3.7), z: 0 };
      const [d, speed, spin] = [at(1, 14), at(12, 33), at(0, 70)];
      const range = (th: number) => {
        flyUntilY(from, { x: 0, y: Math.sin(th) * speed, z: Math.cos(th) * speed }, { x: spin, y: 0, z: 0 }, R, far, 5);
        return far.z;
      };
      let [lo, hi] = [-1.35, 0.62];
      if (range(hi) <= d || range(lo) >= d) continue;
      for (let k = 0; k < 26; k++) {
        const mid = (lo + hi) / 2;
        if (range(mid) < d) lo = mid;
        else hi = mid;
      }
      const th = solveSpeedToFloor(from, 0, d, speed, spin, v, w, land);
      expect(th, `${i}`).toBe((lo + hi) / 2);
      // (told right, a little out, and wrong)
      for (const near of [-0.02, 0.01, 0.2].map((o): [number, number] => [th + o - 0.02, th + o + 0.03]))
        expect(solveSpeedToFloor(from, 0, d, speed, spin, v, w, land, undefined, undefined, near), `${i}`).toBe(th);
    }
  });

  it('one fan of flights does for every height they are struck from: each comes down where that hit does', () => {
    const land = v3();
    for (const y of [3.02, 3.4, 3.9]) {
      const fan = shotFan(y, 27, 55);
      expect(fan).toBe(shotFan(3.7, 27, 55));
      const range = fanRange(fan, y);
      range.forEach((far, i) => {
        const th = fan.angles[i];
        flyUntilY({ x: 0, y, z: 0 }, { x: 0, y: Math.sin(th) * 27, z: Math.cos(th) * 27 }, { x: 55, y: 0, z: 0 }, R, land, 5);
        // (it goes by whole steps: up to one past the landing)
        expect(far, `${y} m, ${th}`).toBeGreaterThanOrEqual(land.z - 1e-9);
        expect(far, `${y} m, ${th}`).toBeLessThan(land.z + (Math.cos(th) * 27) / 240);
        // (and never past the next flight's landing: a target lies between the two either side of the one it picks)
        if (i > 0) expect(range[i - 1], `${y} m, ${th}`).toBeLessThan(land.z);
      });
    }
    // (another speed, or spin, is another fan)
    expect(shotFan(3.7, 26, 55)).not.toBe(shotFan(3.7, 27, 55));
    expect(shotFan(3.7, 27, 50)).not.toBe(shotFan(3.7, 27, 55));
  });
});
