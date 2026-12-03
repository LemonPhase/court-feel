import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHARACTER, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';

const DT = 1 / SIM.hz;

/** an AI athlete (or you) on our court facing the net, drawn every step; `each` before every step */
function drawn(o: { user?: boolean; alert?: number } = {}) {
  const a = new Athlete('OH', 1);
  a.isUser = !!o.user;
  a.place(0, 5, 0);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const L = new THREE.Vector3();
  const R = new THREE.Vector3();
  let t = 0;
  const run = (seconds: number, each: (feet: { L: THREE.Vector3; R: THREE.Vector3; t: number }) => void = () => {}) => {
    const end = t + seconds;
    while (t < end) {
      a.alert = o.alert ?? 1;
      t += DT;
      a.step(DT, t);
      a.interpolate(1);
      v.update(DT, t);
      v.rig.bones.footL.getWorldPosition(L);
      v.rig.bones.footR.getWorldPosition(R);
      each({ L, R, t });
    }
  };
  return { a, v, run };
}

describe('the feet, as the body shows them (CHARACTER.shuffle, CHARACTER.rhythm)', () => {
  it('a side step: moving across its body, the feet never cross (the lead foot steps out, the trail foot closes)', () => {
    for (const way of [1, -1]) {
      const s = drawn();
      s.a.cmd.faceYaw = 0;
      s.a.cmd.moveX = way;
      s.a.cmd.sprint = false;
      // (under way and into the side step first)
      s.run(0.4);
      let closest = Infinity;
      let fromX = NaN;
      s.run(1.2, ({ L, R }) => {
        // facing the net (-z) the body's right is +x: the right foot stays right of the left
        closest = Math.min(closest, R.x - L.x);
        if (Number.isNaN(fromX)) fromX = s.a.pos.x;
      });
      expect(Math.abs(s.a.pos.x - fromX), `way ${way}`).toBeGreaterThan(1);
      expect(closest, `way ${way}`).toBeGreaterThan(0.1);
    }
  });

  it('waiting for the ball, an AI player takes small steps on the spot, one foot then the other, about as often as `hz` pairs a second', () => {
    const s = drawn();
    s.run(1);
    let low = Infinity;
    s.run(0.5, ({ L, R }) => (low = Math.min(low, L.y, R.y)));
    const lifts = { L: 0, R: 0 };
    let up = { L: false, R: false };
    s.run(2, ({ L, R }) => {
      for (const [k, f] of [
        ['L', L],
        ['R', R],
      ] as const) {
        const now = f.y > low + CHARACTER.rhythm.lift * 0.5;
        if (now && !up[k]) lifts[k]++;
        up = { ...up, [k]: now };
      }
    });
    expect(lifts.L).toBeGreaterThanOrEqual(2);
    expect(lifts.R).toBeGreaterThanOrEqual(2);
    expect(lifts.L + lifts.R).toBeLessThanOrEqual(Math.ceil(2 * 2 * CHARACTER.rhythm.hz * 1.5));
    // still on its spot
    expect(Math.hypot(s.a.pos.x, s.a.pos.z - 5)).toBeLessThan(1e-6);
  });

  it('not your own body (your eyes ride on it), and not between rallies', () => {
    for (const o of [{ user: true }, { alert: 0 }]) {
      const s = drawn(o);
      s.run(1);
      let low = Infinity;
      let high = -Infinity;
      s.run(2, ({ L, R }) => {
        low = Math.min(low, L.y, R.y);
        high = Math.max(high, L.y, R.y);
      });
      expect(high - low, JSON.stringify(o)).toBeLessThan(CHARACTER.rhythm.lift * 0.5);
    }
  });
});
