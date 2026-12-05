import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import { middleQuick, offNet, passZone, setsUser } from '../src/game/passZone';

// every fact holds for both teams: the away side (-1) plays the mirror image
const both = (x: number, z: number) => ([1, -1] as const).map((side) => passZone({ x: x * side, z: z * side }, side));

describe('where the setter takes the pass', () => {
  it('a pass 1 m off the net in front of the setter is in system', () => {
    expect(both(1.1, 1.0)).toEqual(['in', 'in']);
  });

  it('a pass on the tape is tight, not out of system', () => {
    expect(both(1.1, 0.15)).toEqual(['tight', 'tight']);
  });

  it('a pass on the 3 m line is HUT (semi-system)', () => {
    expect(both(0, 3.0)).toEqual(['hut', 'hut']);
    expect(both(0, 3.4)).toEqual(['hut', 'hut']);
  });

  it('a pass 3.6 m off the net is HIGH (out of system)', () => {
    expect(both(0, 3.6)).toEqual(['out', 'out']);
  });

  it('pushed along the net to the middle it is still in system', () => {
    expect(both(-1.9, 0.56)).toEqual(['in', 'in']);
  });

  it('pushed towards the right pin it is still in system', () => {
    expect(both(3.5, 0.8)).toEqual(['in', 'in']);
  });

  it('towards the left pin it is HUT', () => {
    expect(both(-3.2, 0.8)).toEqual(['hut', 'hut']);
  });

  it('past either sideline it is HIGH', () => {
    expect(both(4.8, 0.8)).toEqual(['out', 'out']);
    expect(both(-4.8, 0.8)).toEqual(['out', 'out']);
  });

  it('off the net is measured from the net on your own side', () => {
    expect(offNet({ z: 2 }, 1)).toBeCloseTo(2);
    expect(offNet({ z: -2 }, -1)).toBeCloseTo(2);
    expect(offNet({ z: -0.05 }, 1)).toBeCloseTo(-0.05);
  });

  it('HUT! from 2 m: the middle can still get a quick, at a quarter of the chance; from 2.5 m on never', () => {
    expect(middleQuick('in', 1.0)).toBe(1);
    expect(middleQuick('tight', 0.1)).toBe(1);
    expect(middleQuick('hut', 2.0)).toBeCloseTo(AI.zones.hutMiddleWeight, 9);
    expect(AI.zones.hutMiddleWeight).toBeCloseTo(0.25, 9);
    expect(middleQuick('hut', 2.6)).toBe(0);
    expect(middleQuick('out', 1.0)).toBe(0);
  });
});

describe('the setter sets you: the share of the time', () => {
  it('you as the middle off a HUT! pass from 2 m get the quick a quarter as often as in system; a pin as often', () => {
    const rolls = Array.from({ length: 1000 }, (_, i) => (i + 0.5) / 1000);
    const often = (share: number) => rolls.filter((r) => setsUser(r, 0.6, share)).length / rolls.length;
    const hut = middleQuick('hut', 2);
    expect(often(middleQuick('in', 1))).toBeCloseTo(0.6, 2);
    expect(often(hut)).toBeCloseTo(0.6 * AI.zones.hutMiddleWeight, 2);
    expect(often(middleQuick('hut', AI.zones.hutMiddleMax + 0.1))).toBe(0);
  });
});
