import { describe, expect, it } from 'vitest';
import { SIM, type AiTuning } from '../src/config';
import { tuningFor } from '../src/core/level';
import { SetterBrain } from '../src/ai/setter';
import { laneFor } from '../src/game/plays';
import { makeBall, stepBall } from '../src/physics/ball';
import { DT, scene } from './scene';

const avg = (m: number[]) => m.reduce((a, b) => a + b, 0) / m.length;

/**
 * `n` sets by a setter standing still at their spot to the outside's pin, each `err` times as hard
 * to put on the spot as one off a perfect pass (`toUser`: the outside is you): how far each passes
 * from where it was meant to meet the hitter's hand.
 */
function sets(err: number, toUser: boolean, n = 40, ai?: AiTuning, far?: number): number[] {
  const s = scene({ seed: 5 });
  const lane = laneFor('OH', 1);
  const target = { x: lane.x, y: 3.25, z: lane.z };
  const hitter = s.athlete('OH', 1, { x: lane.sx, z: lane.sz }, { user: toUser });
  const passer = s.athlete('L', 1, { x: 0, z: 7 });
  const at = { x: 1.1, z: 0.9 };
  const S = s.athlete('S', 1, at, {
    brain: (a) => {
      // (the one that gets away onto the net is a slip of its own, `AI.tightSet`, and would swamp the spread of the rest)
      a.ai = { ...(ai ?? a.ai), tightSet: { ...a.ai.tightSet, share: 0 } };
      const sb = new SetterBrain(a, at, Math.PI / 2);
      sb.call = () => ({ target, apex: target.y + lane.apexAbove, hitter, err, far });
      return sb;
    },
  });
  const misses: number[] = [];
  for (let i = 0; i < n; i++) {
    S.place(at.x, at.z);
    s.send({ from: { x: at.x - 0.14, y: S.height + 0.22, z: at.z }, v: { x: 0, y: -2, z: 0 } }, { athlete: passer, kind: 'pass', side: 1 });
    s.run(0.2, () => s.sim.ball.lastTouch?.athlete === S);
    expect(s.sim.ball.lastTouch?.athlete).toBe(S);
    const b = makeBall();
    Object.assign(b.p, s.sim.ball.state.p);
    Object.assign(b.v, s.sim.ball.state.v);
    for (let k = 0; k < 4 * SIM.hz && !(b.v.y < 0 && b.p.y < target.y); k++) stepBall(b, DT, s.sim.env, []);
    misses.push(Math.hypot(b.p.x - target.x, b.p.z - target.z));
  }
  return misses;
}

describe("the setter's accuracy follows the pass", () => {
  it('a set twice as hard (a HUT! pass) misses its hitter by about twice as far', () => {
    const easy = avg(sets(1, false));
    const hard = avg(sets(2, false));
    expect(easy).toBeGreaterThan(0.02);
    expect(hard).toBeGreaterThan(1.6 * easy);
  });

  it('a set to you is as accurate as one to an AI hitter, whatever the pass (MatusGib, 2026-12-13)', () => {
    for (const err of [1, 3]) expect(sets(err, true)).toEqual(sets(err, false));
  });
});

describe('sets to you by level (`AI.setToYou`)', () => {
  const rec = tuningFor('rec', 'yours');
  const club = tuningFor('club', 'yours');
  const college = tuningFor('college', 'yours');

  it('at Rec and Club a set to you comes down on its spot, off a good pass or a hard one, and as a high ball from off the net', () => {
    for (const ai of [rec, club])
      for (const [err, far] of [
        [1, undefined],
        [3, undefined],
        [2, 1],
      ] as const)
        expect(Math.max(...sets(err, true, 20, ai, far))).toBeLessThan(0.03);
  });

  it('at Rec a set to an AI hitter still misses: only yours are on the spot', () => {
    expect(avg(sets(3, false, 20, rec))).toBeGreaterThan(0.05);
  });

  it('at College a set to you misses half as far as one to an AI hitter', () => {
    const ratio = avg(sets(3, true, 40, college)) / avg(sets(3, false, 40, college));
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(0.6);
  });
});
