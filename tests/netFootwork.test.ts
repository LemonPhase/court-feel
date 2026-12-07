import { describe, expect, it } from 'vitest';
import { AI, BLOCK_V, NET_STEPS } from '../src/config';
import { netFootwork, pickArms, pickFootwork } from '../src/ai/netFootwork';
import { Athlete } from '../src/game/athlete';
import { netBodyFor, PLAIN_BODY } from '../src/game/netSteps';

// The three versions of an AI blocker's footwork and arms (issue #208, `AI.blockFootwork`). In all of
// them a middle's long move is the sideways approach (Pinto et al. 2019's jab), a pin blocker's the
// cross-step:
// - 1, textbook: a slide for a short move, a cross-step for a long one, the hands up every time.
// - 2, the situation: the time there is chooses the step (a slide that would be late is a drive:
//   one long step and the plant, Pinto et al. 2019, most often on a fast set), and planting on the
//   move swings the arms (Ficklin et al. 2014: the swing block leaves the floor at 0.74 m/s).
// - 3, individual: 2, and each blocker its own: its own speed, step and stronger side
//   (Hernández-Hernández et al. 2020: every blocker faster to the right), its own arms.

const F = AI.blockFootwork;
const { textbook, situation, individual } = BLOCK_V;

function blocker(role: 'MB' | 'OH' | 'OPP' | 'S' = 'MB', side: 1 | -1 = 1, number = 1, name = 'A'): Athlete {
  const a = new Athlete(role, side);
  a.number = number;
  a.name = name;
  a.place(0, 0.45 * side, side === 1 ? 0 : Math.PI);
  return a;
}

describe('the footwork an AI blocker chooses', () => {
  it('goes further than a slide with a cross-step, in every version', () => {
    for (const v of [textbook, situation, individual]) {
      expect(pickFootwork(blocker(), v, F.slideMax + 0.5, Infinity)).toBe('cross');
      expect(pickFootwork(blocker(), v, F.slideMax + 0.5, 0.1)).toBe('cross');
    }
  });

  it('runs a middle’s long move as the sideways approach in every version; a pin blocker keeps the cross-step, square to its hitter', () => {
    for (const v of [textbook, situation, individual]) {
      expect(pickFootwork(blocker('MB'), v, F.approachFrom + 0.5, Infinity)).toBe('approach');
      expect(pickFootwork(blocker('MB'), v, F.approachFrom - 0.2, Infinity)).toBe('cross');
      for (const role of ['OH', 'OPP', 'S'] as const) expect(pickFootwork(blocker(role), v, F.approachFrom + 1.5, Infinity)).toBe('cross');
    }
  });

  it('slides a short move in the textbook version, however late it is', () => {
    expect(pickFootwork(blocker(), textbook, 0.8, Infinity)).toBe('slide');
    expect(pickFootwork(blocker(), textbook, 0.8, 0.05)).toBe('slide');
  });

  it('slides a short move when there is time, and drives it when a slide would be late (the situation)', () => {
    for (const v of [situation, individual]) {
      expect(pickFootwork(blocker(), v, 0.8, Infinity)).toBe('slide');
      expect(pickFootwork(blocker(), v, 0.8, 2)).toBe('slide');
      expect(pickFootwork(blocker(), v, 0.8, 0.3)).toBe('drive');
    }
  });

  it('keeps the footwork it started a move with until the body stops (nobody changes step mid-move)', () => {
    const a = blocker();
    netFootwork(a, situation, 1, 0.3);
    expect(a.cmd.netSteps).toBe('drive');
    a.vel.x = NET_STEPS.top.slide;
    netFootwork(a, situation, 1, Infinity);
    expect(a.cmd.netSteps).toBe('drive');
    a.vel.x = 0;
    netFootwork(a, situation, 1, Infinity);
    expect(a.cmd.netSteps).toBe('slide');
  });

  it('asks for no footwork away from the net', () => {
    const a = blocker();
    a.place(0, 3, 0);
    netFootwork(a, situation, 1, 0.3);
    expect(a.cmd.netSteps).toBeNull();
  });
});

describe('the arms of an AI block jump', () => {
  it('are up in front of the shoulders every time in the textbook version', () => {
    expect(pickArms(blocker(), textbook, 0)).toBe('traditional');
    expect(pickArms(blocker(), textbook, NET_STEPS.top.cross)).toBe('traditional');
  });

  it('swing when it plants on the move, and stay up when it plants still (the situation)', () => {
    expect(pickArms(blocker(), situation, 0)).toBe('traditional');
    expect(pickArms(blocker(), situation, F.swingFrom - 0.1)).toBe('traditional');
    expect(pickArms(blocker(), situation, F.swingFrom + 0.1)).toBe('swing');
  });

  // In men's play the swing block is the block (the owner, who plays, PR 212: "the swing blocking
  // should be more pronounced as it is in men's volleyball"): a blocker who steps into its jump
  // swings, and only one planted still keeps its hands up from the start.
  it('swing when the blocker steps into the jump at all, at a step’s pace (the situation): about the swing block’s own drift, Ficklin’s 0.74 m/s', () => {
    expect(pickArms(blocker(), situation, 0.74)).toBe('swing');
    expect(pickArms(blocker(), situation, 0.2)).toBe('traditional');
  });

  it('swing for most blockers in the individual version, as in men’s play', () => {
    let swing = 0;
    let n = 0;
    for (const side of [1, -1] as const)
      for (const role of ['MB', 'OH', 'OPP'] as const)
        for (let number = 1; number <= 12; number++) {
          if (pickArms(blocker(role, side, number, `P${number}`), individual, NET_STEPS.top.cross) === 'swing') swing++;
          n++;
        }
    expect(swing / n).toBeGreaterThan(0.6);
  });

  it('are each blocker’s own in the individual version: some swing, some wing, some stay up, and planting still all stay up', () => {
    const seen = new Set<string>();
    let n = 0;
    for (const side of [1, -1] as const)
      for (const role of ['MB', 'OH', 'OPP'] as const)
        for (let number = 1; number <= 12; number++) {
          const a = blocker(role, side, number, `P${number}`);
          expect(pickArms(a, individual, 0)).toBe('traditional');
          seen.add(pickArms(a, individual, NET_STEPS.top.cross));
          n++;
        }
    expect(n).toBeGreaterThan(50);
    expect(seen).toEqual(new Set(['traditional', 'wing', 'swing']));
  });

  it('are the same for the same blocker every time (no dice: who it is decides)', () => {
    const a = blocker('OH', -1, 7, 'Kowal');
    const b = blocker('OH', -1, 7, 'Kowal');
    for (const s of [0.5, 1, 1.5, 2, 2.5, 3]) expect(pickArms(a, individual, s)).toBe(pickArms(b, individual, s));
  });
});

describe('a blocker’s own body along the net (the individual version)', () => {
  it('is the same for the same blocker, and spread within `NET_STEPS.vary` across blockers', () => {
    expect(netBodyFor('MB|1|3|A', 1)).toEqual(netBodyFor('MB|1|3|A', 1));
    const V = NET_STEPS.vary;
    const speeds = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const b = netBodyFor(`MB|1|${i}|P`, 1);
      expect(Math.abs(b.speed - 1)).toBeLessThanOrEqual(V.speed);
      expect(Math.abs(b.step - 1)).toBeLessThanOrEqual(V.step);
      speeds.add(b.speed);
    }
    expect(speeds.size).toBeGreaterThan(30);
  });

  it('is faster to its own right, on either side of the net', () => {
    for (let i = 0; i < 20; i++) {
      // home faces -z: its right is +x; away faces +z: its right is -x
      const home = netBodyFor(`OH|1|${i}|P`, 1);
      const away = netBodyFor(`OH|-1|${i}|P`, -1);
      expect(home.plusX).toBeGreaterThan(home.minusX);
      expect(away.minusX).toBeGreaterThan(away.plusX);
      expect(home.plusX).toBeLessThanOrEqual(1 + NET_STEPS.vary.side);
    }
  });

  it('is plain in the other versions, and for the player’s own athlete in every version', () => {
    const a = blocker();
    netFootwork(a, situation, 1, Infinity);
    expect(a.netBody).toEqual(PLAIN_BODY);
    netFootwork(a, individual, 1, Infinity);
    expect(a.netBody).not.toEqual(PLAIN_BODY);
    a.isUser = true;
    netFootwork(a, individual, 1, Infinity);
    expect(a.netBody).toEqual(PLAIN_BODY);
  });
});
