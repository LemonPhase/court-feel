import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import { D_PLAY, LANES, SETTER_PLAYS } from '../src/game/plays';
import { semiPlay } from '../src/game/semiSystem';

// Off a semi-system pass the setter still sets every hitter: the set they run adapts to where the
// setter takes it (MatusGib, 2026-12-05). `at` is the setter's feet; the home side plays on +z.

const call = (k: keyof typeof SETTER_PLAYS, short: string) => SETTER_PLAYS[k].find((p) => p.short === short)!;
/** the setter on their own side of the court's middle (right of it, facing the left pin), `d` m off the net */
const right = (d: number) => ({ x: 1.1, z: d });
/** the setter pulled past the middle towards the left pin */
const left = (d: number) => ({ x: -2.0, z: d });

describe('semi-system: each hitter runs a set the pass allows', () => {
  it('the outside keeps a go within 3 m of the net and runs a hut further off; their high ball stays high', () => {
    expect(semiPlay('OH', call('OH', 'Go'), right(2.5), 1)!.short).toBe('Go');
    expect(semiPlay('OH', call('OH', 'Go'), right(3.2), 1)!.short).toBe('Hut');
    expect(semiPlay('OH', call('OH', 'High'), right(2.0), 1)!.short).toBe('High');
    expect(semiPlay('OH', call('OH', 'Hut'), right(2.0), 1)!.short).toBe('Hut');
  });

  it('an inside call (a 3 or a 2) becomes a go within 3 m, a hut beyond', () => {
    expect(semiPlay('OH', call('OH', '3'), right(2.0), 1)!.short).toBe('Go');
    expect(semiPlay('OH', call('OH', '2'), right(3.3), 1)!.short).toBe('Hut');
    expect(AI.zones.goMax).toBeCloseTo(3, 9);
  });

  it('the opposite keeps a fast or a back set; their quick behind becomes the high ball to the pin (MatusGib, 2026-12-14), a back 2 or an X a fast', () => {
    expect(semiPlay('OPP', call('OPP', 'Fast'), right(3.2), 1)!.short).toBe('Fast');
    expect(semiPlay('OPP', call('OPP', 'Back'), right(3.2), 1)!.short).toBe('Back');
    expect(semiPlay('OPP', call('OPP', 'Back 1'), right(2.0), 1)!.short).toBe('Back');
    expect(semiPlay('OPP', call('OPP', 'Back 1'), right(3.2), 1)!.short).toBe('Back');
    expect(semiPlay('OPP', call('OPP', 'Back 2'), right(2.0), 1)!.short).toBe('Fast');
    expect(semiPlay('OPP', call('OPP', 'X'), right(2.0), 1)!.short).toBe('Fast');
    // a back-row opposite (the setter is front row) still hits the D
    expect(semiPlay('OPP', D_PLAY, right(2.0), 1)!.short).toBe('D');
  });

  it('off the net the middle runs a shoot; with the setter pulled past the middle, a back 1; past 3 m no quick', () => {
    for (const c of ['1', 'Push', 'Shoot', 'Back 1']) {
      expect(semiPlay('MB', call('MB', c), right(2.8), 1)!.short).toBe('Shoot');
      expect(semiPlay('MB', call('MB', c), left(2.0), 1)!.short).toBe('Back 1');
      expect(semiPlay('MB', call('MB', c), right(3.2), 1)).toBeNull();
    }
    expect(AI.zones.semiQuickMax).toBeCloseTo(3, 9);
  });

  it('the pipe runs a bic in front of the setter or a back bic behind, met near the middle of the court either way', () => {
    for (const c of ['Bic', 'Back bic', 'Behind']) {
      const front = semiPlay('PIPE', call('PIPE', c), right(2.5), 1)!;
      const behind = semiPlay('PIPE', call('PIPE', c), left(2.5), 1)!;
      expect(front.short).toBe('Bic');
      expect(behind.short).toBe('Back bic');
      expect(front.lane.x).toBeCloseTo(LANES.L.x, 6);
      expect(behind.lane.x).toBeCloseTo(LANES.L.x, 6);
    }
  });

  it("a high pipe stays high, as the outside's does: the high ball is never made faster", () => {
    for (const at of [right(2.5), left(2.5), right(3.3)]) expect(semiPlay('PIPE', call('PIPE', 'High'), at, 1)!.short).toBe('High');
  });

  it('on the far side of the net the same: their setter pulled towards their left pin sets the back 1', () => {
    expect(semiPlay('MB', call('MB', '1'), { x: 2.0, z: -2.0 }, -1)!.short).toBe('Back 1');
    expect(semiPlay('MB', call('MB', '1'), { x: -1.1, z: -2.0 }, -1)!.short).toBe('Shoot');
  });
});
