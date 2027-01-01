import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/mathx';
import { hypot2, hypot3 } from '../src/physics/hypot';

// The play is the same on every run only if every last digit is: these must be the browser's own `Math.hypot`, not near it.
describe('a length worked out the quick way', () => {
  it("is Math.hypot's to the last bit, for the smallest and the largest numbers the game has", () => {
    const rng = new Rng(7);
    const any = () => (rng.next() - 0.5) * 10 ** (rng.next() * 14 - 9);
    for (let i = 0; i < 200_000; i++) {
      const [x, y, z] = [any(), any(), any()];
      if (hypot3(x, y, z) !== Math.hypot(x, y, z) || hypot2(x, y) !== Math.hypot(x, y))
        expect([hypot3(x, y, z), hypot2(x, y)], `${x}, ${y}, ${z}`).toEqual([Math.hypot(x, y, z), Math.hypot(x, y)]);
    }
  });

  it('and with nothing, a side of nothing, or a number that is none', () => {
    const odd = [0, -0, 1, -2.5, 1e-300, Infinity, -Infinity, NaN];
    for (const x of odd)
      for (const y of odd) {
        expect(hypot2(x, y), `${x}, ${y}`).toBe(Math.hypot(x, y));
        for (const z of odd) expect(hypot3(x, y, z), `${x}, ${y}, ${z}`).toBe(Math.hypot(x, y, z));
      }
  });
});
