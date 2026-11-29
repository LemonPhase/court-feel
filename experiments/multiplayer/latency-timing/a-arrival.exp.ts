import { describe, expect, it } from 'vitest';
import { TOUCH_SCENES } from './lib/touchScenes';
import { TICK_MS } from './lib/record';

describe('probe', () => {
  for (const sc of TOUCH_SCENES) {
    it(sc.id, () => {
      for (const d of [0, 3, 6, 12, 18, 24]) {
        const r = sc.run(d);
        console.log(
          sc.id,
          (d * TICK_MS).toFixed(0),
          r.grade,
          r.note,
          'err',
          r.errMs.toFixed(0),
          'v',
          r.speed.toFixed(1),
          'land',
          r.land ? `${r.land.x.toFixed(1)},${r.land.z.toFixed(1)}` : '-',
          r.call,
          JSON.stringify(r.extra),
          'tick',
          r.contactTick,
          'act',
          r.rec?.act?.tick,
        );
      }
      expect(true).toBe(true);
    });
  }
});
