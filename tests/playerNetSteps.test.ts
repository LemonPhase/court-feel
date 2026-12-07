import { describe, expect, it } from 'vitest';
import { AI, BLOCK_V, NET_STEPS, type BlockVersion } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import { DT, scene } from './scene';

// The player's own blocker moves along the net as the AI's do (issue #208): a blocker is no
// sprinter there. Without Shift the feet slide (step-close, never crossed; about 2 m/s), with Shift
// it runs the sideways approach (a jab, then the legs passing each other side-on, the attack
// approach run along the net: Pinto et al. 2019's jab), as fast as its attack approach. Short, it is
// the three-step crossover. Only at the net, on their ball: anywhere else, and
// on their own team's ball (a hitter's approach, a setter going to the net), the body runs as before.

interface Moved {
  me: Athlete;
  peak: number;
  crossedOnce: boolean;
  /** the arms its block jump would plant with, at its fastest */
  armsAtPeak: string | null;
}

/** the player's middle, `z` m from the net, held to +x for `t` s (with Shift or not) */
function move(o: { sprint: boolean; z?: number; theirBall?: boolean; t?: number; v?: BlockVersion }): Moved {
  const s = scene();
  s.sim.blockVersion = o.v ?? BLOCK_V.situation;
  const me = s.athlete('MB', 1, { x: -4, z: o.z ?? 0.45, yaw: 0 }, { user: {} });
  if (o.theirBall ?? true) {
    // their setter's high ball, on their side, in the air for the whole test
    s.send({ from: { x: 0, y: 2.6, z: -2.5 }, to: { x: 3, y: 2.4, z: -1 }, apex: 9 }, { athlete: null, kind: 'set', side: -1 });
  }
  const r: Moved = { me, peak: 0, crossedOnce: false, armsAtPeak: null };
  for (let t = 0; t < (o.t ?? 2.2); t += DT) {
    me.cmd.moveX = 1;
    me.cmd.moveZ = 0;
    me.cmd.sprint = o.sprint;
    me.cmd.faceYaw = 0;
    s.step();
    if (me.netFeet.crossed) r.crossedOnce = true;
    const v = Math.abs(me.vel.x);
    if (v > r.peak) {
      r.peak = v;
      r.armsAtPeak = me.cmd.blockArms ?? null;
    }
  }
  return r;
}

describe('the player’s blocker along the net', () => {
  it('slides without Shift: about 2 m/s, the feet never crossed', () => {
    const r = move({ sprint: false });
    expect(r.me.cmd.netSteps).toBe('slide');
    expect(r.crossedOnce).toBe(false);
    expect(r.peak).toBeLessThan(NET_STEPS.top.slide + 0.05);
    expect(r.peak).toBeGreaterThan(NET_STEPS.top.slide - 0.3);
  });

  it('runs the sideways approach with Shift, the legs passing each other: as fast as its attack approach, no faster', () => {
    const r = move({ sprint: true });
    expect(r.me.cmd.netSteps).toBe('approach');
    expect(r.crossedOnce).toBe(true);
    expect(r.peak).toBeGreaterThan(r.me.stats.approachSpeed * 0.9);
    expect(r.peak).toBeLessThan(r.me.stats.approachSpeed + 0.05);
  });

  it('runs as before away from the net, and at the net on their own team’s ball', () => {
    const off = move({ sprint: true, z: 3 });
    const ours = move({ sprint: true, theirBall: false });
    expect(off.me.cmd.netSteps ?? null).toBeNull();
    expect(ours.me.cmd.netSteps ?? null).toBeNull();
    expect(off.peak).toBeGreaterThan(NET_STEPS.top.cross + 0.3);
    expect(ours.peak).toBeGreaterThan(NET_STEPS.top.cross + 0.3);
  });

  it('plants with its hands up in the textbook version, and swings its arms planting on the move in the others', () => {
    expect(move({ sprint: true, v: BLOCK_V.textbook }).armsAtPeak).toBe('traditional');
    for (const v of [BLOCK_V.situation, BLOCK_V.individual]) {
      const r = move({ sprint: true, v });
      expect(r.peak).toBeGreaterThan(AI.blockFootwork.swingFrom);
      expect(r.armsAtPeak).toBe('swing');
      // standing, the hands go up
      expect(move({ sprint: false, v, t: DT }).armsAtPeak ?? 'traditional').toBe('traditional');
    }
  });

  it('keeps its own body plain in every version (the player’s speed is theirs to learn, not a hash)', () => {
    const r = move({ sprint: true, v: BLOCK_V.individual, t: 0.3 });
    expect(r.me.netBody).toEqual({ speed: 1, step: 1, plusX: 1, minusX: 1 });
  });
});
