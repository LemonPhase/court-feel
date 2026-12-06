import { describe, expect, it } from 'vitest';
import { CHARACTER, SIM } from '../src/config';
import { moveTo } from '../src/ai/brain';
import { crossedFoot, leadLanding, netHips, netShoulders, stepFront, stepLift } from '../src/character/netStepMotion';
import { Athlete } from '../src/game/athlete';
import type { NetStep, StepRole } from '../src/game/netSteps';

// What a blocker's footwork along the net looks like (issue #208, `CHARACTER.netStep`), drawn from
// the simulation's feet:
// - a slide skims: the feet low and level with each other, the hips square to the net;
// - a cross-step opens the hips toward where it goes, the trail foot crosses over in front of the
//   other (toward the net) and the lead foot comes round behind it to plant; the shoulders stay
//   square ("hips open, shoulders square");
// - the sideways approach (a middle's long move, Pinto et al. 2019's jab) runs side-on: the hips
//   and shoulders turned along the net, the legs passing under the body with a runner's knee lift,
//   squaring up on the brake step and the plant;
// - a block jump that drifts lands on the lead foot first (Lobietti et al. 2010: about half of
//   men's block landings are on one foot, more after moving along the net).

const DT = 1 / SIM.hz;
const N = CHARACTER.netStep;

interface Sample {
  t: number;
  swing: -1 | 0 | 1;
  role: StepRole;
  u: number;
  crossed: boolean;
  hips: number;
  stepping: NetStep;
}

/** a home middle (facing -z: its right is +x) sent `dist` m to its right with this footwork */
function samples(kind: NetStep, dist: number, side: 1 | -1 = 1): { a: Athlete; s: Sample[] } {
  const a = new Athlete('MB', side);
  a.place(0, 0.45 * side, side === 1 ? 0 : Math.PI);
  const s: Sample[] = [];
  for (let t = 0; t < 1.6; t += DT) {
    a.cmd.netSteps = kind;
    moveTo(a, dist * side, 0.45 * side, { face: side === 1 ? 0 : Math.PI, arrive: 0.3 });
    a.step(DT, t);
    const f = a.netFeet;
    s.push({ t, swing: f.swing, role: f.role, u: f.u, crossed: f.crossed, hips: netHips(f, side), stepping: f.stepping });
  }
  return { a, s };
}

describe('a blocker’s footwork along the net, drawn', () => {
  it('slides with the hips square and the feet low', () => {
    const { s } = samples('slide', 1.2);
    expect(s.some((x) => x.swing !== 0)).toBe(true);
    for (const x of s) expect(x.hips).toBe(0);
    expect(N.lift.lead).toBeLessThan(N.lift.cross);
    expect(N.lift.close).toBeLessThan(N.lift.cross);
  });

  it('opens the hips toward where it goes on a cross-step, on either side of the net', () => {
    for (const side of [1, -1] as const) {
      const { s } = samples('cross', 3, side);
      const crossing = s.filter((x) => x.swing !== 0 && x.role === 'cross');
      expect(crossing.length).toBeGreaterThan(0);
      // going to its right: the hips turn right, which is the drawn hips' negative turn
      for (const x of crossing) expect(x.hips).toBeCloseTo(-N.hips.cross, 5);
    }
  });

  it('squares the hips again, half on the round step and all once it stands', () => {
    const { s } = samples('cross', 1.6);
    const round = s.filter((x) => x.swing !== 0 && x.role === 'round');
    expect(round.length).toBeGreaterThan(0);
    const end = round[round.length - 1];
    expect(Math.abs(end.hips)).toBeLessThan(N.hips.cross);
    expect(Math.abs(end.hips)).toBeGreaterThan(N.hips.cross * (1 - N.square) - 0.05);
    expect(s[s.length - 1].hips).toBe(0);
  });

  it('crosses the trail foot over in front, toward the net, and brings the lead foot round behind', () => {
    for (let u = 0.1; u < 1; u += 0.1) expect(stepFront('cross', u, 0)).toBeGreaterThan(0);
    expect(stepFront('cross', 1, 0)).toBeCloseTo(N.front, 6);
    for (let u = 0.1; u < 1; u += 0.1) expect(stepFront('round', u, 0)).toBeLessThan(0);
    // a step that is not a crossover ends level with the body, from wherever it lifted
    expect(stepFront('round', 1, N.front)).toBeCloseTo(0, 6);
    expect(stepFront('lead', 1, N.front)).toBeCloseTo(0, 6);
    // a foot is up only in its step, highest in the middle
    expect(stepLift('cross', 0)).toBe(0);
    expect(stepLift('cross', 0.5)).toBeCloseTo(N.lift.cross, 6);
    expect(stepLift('cross', 1)).toBeCloseTo(0, 6);
  });

  it('has the trail foot in front while the legs are crossed', () => {
    const { a, s } = samples('cross', 3);
    expect(s.some((x) => x.crossed)).toBe(true);
    // a home blocker going to its right (+x): its left foot is the trail foot
    expect(crossedFoot(a.netFeet, 1)).toBe(-1);
  });

  it('runs the sideways approach side-on: the hips turned along the net, the shoulders with them, squaring up on the brake step', () => {
    for (const side of [1, -1] as const) {
      const { s } = samples('approach', 4, side);
      const strides = s.filter((x) => x.swing !== 0 && x.role === 'cross' && x.stepping === 'approach');
      expect(strides.length).toBeGreaterThan(0);
      for (const x of strides) expect(x.hips).toBeCloseTo(-N.hips.approach, 5);
      // more than a cross-step's: side-on, not hips-open-shoulders-square
      expect(N.hips.approach).toBeGreaterThan(N.hips.cross);
      const round = s.filter((x) => x.swing !== 0 && x.role === 'round' && x.stepping === 'approach');
      expect(round.length).toBeGreaterThan(0);
      const end = round[round.length - 1];
      expect(Math.abs(end.hips)).toBeLessThan(N.hips.approach);
    }
    expect(N.shoulders).toBeGreaterThan(0.75);
  });

  it('strides like a runner on the approach: the knee higher than a cross-step’s, the feet passing under the body, not crossing in front', () => {
    expect(stepLift('cross', 0.5, true)).toBeGreaterThan(stepLift('cross', 0.5));
    expect(stepFront('cross', 1, 0, true)).toBeLessThan(stepFront('cross', 1, 0) / 2);
    expect(stepFront('round', 0.5, 0, true)).toBeGreaterThan(stepFront('round', 0.5, 0));
    // a slide is a slide whatever: the flag is the approach's
    expect(stepLift('lead', 0.5, true)).toBe(stepLift('lead', 0.5));
  });

  it('turns the shoulders only in the approach, and never the player’s', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 0.45, 0);
    let ran = false;
    for (let t = 0; t < 1.6 && !ran; t += DT) {
      a.cmd.netSteps = 'cross';
      moveTo(a, 6, 0.45, { face: 0, arrive: 0.3 });
      a.step(DT, t);
      ran = a.netFeet.stepping === 'approach';
    }
    expect(ran).toBe(true);
    expect(netShoulders(a.netFeet, false)).toBe(N.shoulders);
    expect(netShoulders(a.netFeet, true)).toBe(0);
    expect(netShoulders(samples('cross', 1.6).a.netFeet, false)).toBe(0);
  });

  it('lands a drifting block on the lead foot first, and a still one on two feet', () => {
    // Ficklin et al. 2014: 0.19 m/s of drift on a traditional block, 0.74 m/s on a swing block
    expect(leadLanding(0.19)).toBe(0);
    expect(leadLanding(0.74)).toBe(1);
    expect(leadLanding(-0.74)).toBe(1);
    expect(leadLanding(0.5)).toBeGreaterThan(0);
    expect(leadLanding(0.5)).toBeLessThan(1);
  });
});
