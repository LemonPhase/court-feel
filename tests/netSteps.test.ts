import { describe, expect, it } from 'vitest';
import { NET_STEPS, PLAYER, SIM, TIMING } from '../src/config';
import { moveTo, stop } from '../src/ai/brain';
import { Athlete } from '../src/game/athlete';
import { blockArmsUp } from '../src/game/blockHands';
import type { BlockArms, NetStep } from '../src/game/netSteps';

// A blocker's feet along the net (issue #208). What the real court does, and where it was measured:
//
// - A slide (step-close) never crosses the feet: the lead foot steps, the other closes to it.
// - A cross-step opens with the lead foot, the trail foot crosses over in front of it, and the lead
//   foot comes round to plant: nobody jumps with the legs crossed. From the crossing foot landing to
//   take-off is about half a second (Hernández-Hernández et al. 2020, Symmetry 12:1027: the third
//   step and the plant, 0.14-0.16 s and 0.29-0.33 s).
// - A 3 m cross-step block, standing start to take-off, takes 1.08-1.21 s (Ficklin et al. 2014,
//   9 Division I blockers, 3.0 m to the right); the hip moves at about 2.3 m/s in its second and
//   third steps (Wei et al. 2026, PeerJ, 22 youth men): a blocker along the net is far slower than
//   the same body running.
// - A traditional block (hands up in front of the shoulders) leaves the floor at 0.19 ± 0.13 m/s
//   along the net, a swing block at 0.74 ± 0.24 m/s, and jumps higher (centre of mass 0.38 m against
//   0.32 m: Ficklin et al. 2014).
// - A long move is a sideways approach (Pinto et al. 2019's jab step: the shoulders perpendicular to
//   the net, running along it, and the plant turning square), an attack approach run along the
//   net: as fast as that body's approach, and a middle gets from the middle of the net to the pin
//   blocker in time to close a men's high ball (the owner's call, issue #208: the papers' blockers,
//   youth men and college women, are slower than an elite middle).

const DT = 1 / SIM.hz;

interface Run {
  a: Athlete;
  t: number;
  /** the fastest the body went along the net (m/s) */
  peak: number;
  /** when it left the floor (s from the start; -1: it did not) */
  takeoff: number;
  /** its speed along the net as it left the floor (m/s) */
  vx: number;
  /** the feet were crossed at some step */
  crossedOnce: boolean;
  /** the feet were crossed while the body was planting or leaving the floor */
  crossedAtPlant: boolean;
  /** when the jump was pressed, and when the crossing foot last landed before take-off */
  pressT: number;
  crossLandT: number;
}

interface Drive {
  kind: NetStep;
  arms?: BlockArms;
  /** how far along the net to go (m, +x) */
  dist: number;
  /** press the jump when this near the spot (m) */
  pressAt?: number;
  /** press the jump the first time the feet are crossed */
  pressCrossed?: boolean;
  /** give up after this long (s) */
  maxT?: number;
}

/** a middle at the net, standing still, sent `dist` m along it with this footwork */
function drive(d: Drive): Run {
  const a = new Athlete('MB', 1);
  a.place(0, 0.45, 0);
  const r: Run = { a, t: 0, peak: 0, takeoff: -1, vx: 0, crossedOnce: false, crossedAtPlant: false, pressT: -1, crossLandT: -1 };
  let wasCrossing = false;
  for (let t = 0; t < (d.maxT ?? 3); t += DT) {
    r.t = t;
    a.cmd.netSteps = d.kind;
    a.cmd.blockArms = d.arms ?? 'traditional';
    if (a.state === 'ground' || a.state === 'land') {
      const arrive = Math.max(0.3, (a.speed * a.speed) / 40);
      moveTo(a, d.dist, 0.45, { face: 0, arrive });
    }
    const left = Math.abs(d.dist - a.pos.x);
    // (a blocker plants where the plant's braking stops it on the spot, not after creeping up to it)
    const stopIn = (a.speed * a.speed) / (2 * PLAYER.plantBrake);
    const press = d.pressCrossed ? a.netFeet.crossed : left < Math.max(d.pressAt ?? 0.08, stopIn);
    if (r.pressT < 0 && press && a.canJump()) {
      if (a.jumpPress()) {
        a.jumpRelease();
        r.pressT = t;
      }
    }
    a.step(DT, t);
    const f = a.netFeet;
    if (f.crossed) r.crossedOnce = true;
    if (wasCrossing && !f.crossing && f.crossed) r.crossLandT = t;
    wasCrossing = f.crossing;
    if ((a.state === 'load' || a.state === 'air') && a.stateT <= DT + 1e-9 && f.crossed) r.crossedAtPlant = true;
    r.peak = Math.max(r.peak, Math.abs(a.vel.x));
    if (a.state === 'air' && r.takeoff < 0) {
      r.takeoff = t;
      r.vx = Math.abs(a.vel.x);
    }
    if (r.takeoff >= 0 && t > r.takeoff + 0.2) break;
  }
  return r;
}

describe('a blocker along the net', () => {
  it('slides without ever crossing the feet', () => {
    const r = drive({ kind: 'slide', dist: 1.2, maxT: 1.6 });
    expect(r.crossedOnce).toBe(false);
    // and it got there: the slide moves the body
    expect(r.a.pos.x).toBeGreaterThan(1.0);
  });

  it('crosses over on a cross-step, and never plants with the legs crossed', () => {
    const r = drive({ kind: 'cross', dist: 3 });
    expect(r.crossedOnce).toBe(true);
    expect(r.takeoff).toBeGreaterThan(0);
    expect(r.crossedAtPlant).toBe(false);
  });

  it('pressed with the legs crossed, the plant waits for the lead foot to come round: up about half a second after the crossing foot lands', () => {
    const r = drive({ kind: 'cross', dist: 3, pressCrossed: true });
    expect(r.pressT).toBeGreaterThan(0);
    expect(r.crossedAtPlant).toBe(false);
    expect(r.takeoff).toBeGreaterThan(r.pressT);
    expect(r.crossLandT).toBeGreaterThan(0);
    const fromCross = r.takeoff - r.crossLandT;
    expect(fromCross).toBeGreaterThan(0.12);
    expect(fromCross).toBeLessThan(0.55);
  });

  it('takes about 1.1-1.4 s from a standing start to leave the floor 3 m along the net on a cross-step', () => {
    const r = drive({ kind: 'cross', dist: 3 });
    expect(r.takeoff).toBeGreaterThan(1.0);
    expect(r.takeoff).toBeLessThan(1.45);
  });

  it('moves along the net slower than it runs on a slide and a cross-step: a slide tops out near 2 m/s, a cross-step near 3.5 m/s', () => {
    const slide = drive({ kind: 'slide', dist: 4, maxT: 2.5, pressAt: -1 });
    const cross = drive({ kind: 'cross', dist: 1.8, pressAt: -1 });
    expect(slide.peak).toBeLessThan(NET_STEPS.top.slide + 0.05);
    expect(slide.peak).toBeGreaterThan(NET_STEPS.top.slide - 0.3);
    expect(cross.peak).toBeLessThan(NET_STEPS.top.cross + 0.05);
    expect(cross.peak).toBeGreaterThan(slide.peak + 0.5);
    expect(cross.peak).toBeLessThan(cross.a.stats.approachSpeed * 0.8);
  });

  it('runs a long move as a sideways approach, as fast as its attack approach: from a standing start 3.5 m along the net and off the floor in about a second', () => {
    const r = drive({ kind: 'approach', dist: 3.5, arms: 'swing' });
    expect(r.peak).toBeGreaterThan(r.a.stats.approachSpeed * 0.9);
    expect(r.peak).toBeLessThan(r.a.stats.approachSpeed + 0.05);
    expect(r.takeoff).toBeGreaterThan(0.8);
    expect(r.takeoff).toBeLessThan(1.05);
    // it runs: the legs pass each other, and it never plants them crossed
    expect(r.crossedOnce).toBe(true);
    expect(r.crossedAtPlant).toBe(false);
    // a swing block out of it drifts on
    expect(r.vx).toBeGreaterThan(0.6);
    // far faster than a cross-step over the same way
    const cross = drive({ kind: 'cross', dist: 3.5, arms: 'swing' });
    expect(cross.takeoff - r.takeoff).toBeGreaterThan(0.2);
  });

  it('a cross-step kept up (past `NET_STEPS.runAfter` crossovers) turns into the sideways approach', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 0.45, 0);
    const seen: string[] = [];
    for (let t = 0; t < 1.5; t += DT) {
      a.cmd.netSteps = 'cross';
      moveTo(a, 6, 0.45, { face: 0, arrive: 0.3 });
      a.step(DT, t);
      const k = a.netFeet.stepping;
      if (seen[seen.length - 1] !== k) seen.push(k);
      if (k === 'cross') expect(a.netFeet.crossovers).toBeLessThanOrEqual(NET_STEPS.runAfter);
    }
    expect(seen).toEqual(['cross', 'approach']);
    expect(Math.abs(a.vel.x)).toBeGreaterThan(a.stats.approachSpeed * 0.9);
  });

  it('leaves the floor almost still on a traditional block, and drifting on a swing block, higher', () => {
    // (both planted at full speed, a metre short of the spot)
    const trad = drive({ kind: 'cross', dist: 3, arms: 'traditional', pressAt: 1 });
    const swing = drive({ kind: 'cross', dist: 3, arms: 'swing', pressAt: 1 });
    expect(trad.vx).toBeLessThan(0.4);
    expect(swing.vx).toBeGreaterThan(0.45);
    expect(swing.vx).toBeLessThan(1.0);
    expect(swing.a.jumpH / trad.a.jumpH).toBeGreaterThan(1.12);
    expect(swing.a.jumpH / trad.a.jumpH).toBeLessThan(1.26);
  });

  it('standing still, the feet come back under the body, uncrossed', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 0.45, 0);
    let t = 0;
    // a cross-step stopped short, mid-step
    for (; t < 0.55; t += DT) {
      a.cmd.netSteps = 'cross';
      moveTo(a, 3, 0.45, { face: 0, arrive: 0.3 });
      a.step(DT, t);
    }
    for (const end = t + 0.8; t < end; t += DT) {
      a.cmd.netSteps = 'cross';
      a.cmd.moveX = 0;
      a.cmd.moveZ = 0;
      a.step(DT, t);
    }
    const f = a.netFeet;
    expect(f.crossed).toBe(false);
    expect(f.swing).toBe(0);
    const w = NET_STEPS.stance * a.height;
    expect(Math.abs((f.l + f.r) / 2 - a.pos.x)).toBeLessThan(0.5 * w);
    expect(Math.abs(Math.abs(f.r - f.l) - 2 * w)).toBeLessThan(0.5 * w);
  });

  it('away from the net (no footwork asked for) moves as before', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 3, 0);
    let peak = 0;
    for (let t = 0; t < 1.5; t += DT) {
      a.cmd.netSteps = null;
      moveTo(a, 4, 3, { face: 0, arrive: 0.3, sprintDist: 0 });
      a.step(DT, t);
      peak = Math.max(peak, Math.abs(a.vel.x));
    }
    expect(peak).toBeGreaterThan(NET_STEPS.top.cross + 0.5);
  });

  it('a swing or a chicken-wing block has its hands down and back while it plants, and up only after the take-off; a traditional block has them up from the press', () => {
    const at: Record<BlockArms, { load: number; takeoff: number; after: number }> = {} as never;
    for (const arms of ['traditional', 'wing', 'swing'] as const) {
      const a = new Athlete('MB', 1);
      a.place(0, 0.45, 0);
      a.cmd.netSteps = 'slide';
      a.cmd.blockArms = arms;
      // (the block pressed first, standing, and the jump after the arms would be up)
      const act = a.startAction('block', 0);
      let t = 0;
      for (; t < 2 * TIMING.blockArmTime; t += DT) a.step(DT, t);
      a.jumpPress();
      a.jumpRelease();
      let load = 1;
      for (; a.state !== 'air' && t < 1; t += DT) {
        a.step(DT, t);
        if (a.state === 'load') load = Math.min(load, blockArmsUp(a, act, t));
      }
      const takeoff = blockArmsUp(a, act, a.takeoffT);
      const lag = arms === 'traditional' ? 0 : NET_STEPS.arms[arms].up;
      at[arms] = { load, takeoff, after: blockArmsUp(a, act, a.takeoffT + lag + DT) };
    }
    expect(at.traditional.load).toBe(1);
    expect(at.traditional.takeoff).toBe(1);
    for (const arms of ['wing', 'swing'] as const) {
      expect(at[arms].load).toBe(0);
      expect(at[arms].takeoff).toBeLessThan(at.traditional.takeoff);
      expect(at[arms].after).toBe(1);
    }
    // the wing's hands start at the chest: they are up before the swing's
    expect(NET_STEPS.arms.wing.up).toBeLessThan(NET_STEPS.arms.swing.up);
  });

  it('a brain that presses before it asks for its footwork that step still plants a block jump, with its block arms, and keeps the release', () => {
    // (the simulation clears the footwork before the brains run: a brain reading the play presses first)
    for (const pressCrossed of [false, true]) {
      const a = new Athlete('MB', 1);
      a.place(0, 0.45, 0);
      a.cmd.blockArms = 'swing';
      let t = 0;
      let pressed = -1;
      let takeoff = -1;
      for (; t < 3 && takeoff < 0; t += DT) {
        const ready = pressCrossed ? a.netFeet.crossed : a.pos.x > 1.5;
        if (pressed < 0 && ready && a.canJump()) {
          a.cmd.netSteps = null;
          a.jumpPress();
          a.jumpRelease();
          pressed = t;
        } else {
          a.cmd.netSteps = pressed < 0 ? 'cross' : null;
          if (pressed < 0) moveTo(a, 4, 0.45, { face: 0, arrive: 0.3 });
        }
        a.step(DT, t);
        if (a.state === 'air') takeoff = t;
      }
      expect(pressed).toBeGreaterThan(0);
      expect(a.blockArms).toBe('swing');
      // it braked to its arms' carry and went: not held in the plant until the longest load
      expect(takeoff - pressed).toBeLessThan(PLAYER.loadMax + (pressCrossed ? NET_STEPS.step.cross.time + NET_STEPS.step.round.time : 0));
      expect(Math.abs(a.vel.x)).toBeLessThan(1.0);
    }
  });

  it('a blocker who will swing keeps its hands down while it runs along the net, block pressed or not; standing, they go up', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 0.45, 0);
    const act = a.startAction('block', 0);
    let t = 0;
    let upRunning = 0;
    for (; t < 0.6; t += DT) {
      a.cmd.netSteps = 'cross';
      a.cmd.blockArms = 'swing';
      moveTo(a, 4, 0.45, { face: 0, arrive: 0.3 });
      a.step(DT, t);
      if (t > TIMING.blockArmTime) upRunning = Math.max(upRunning, blockArmsUp(a, act, t));
    }
    expect(Math.abs(a.vel.x)).toBeGreaterThan(2);
    expect(upRunning).toBe(0);
    // standing at the net it would plant traditional: the hands are up
    a.cmd.blockArms = 'traditional';
    expect(blockArmsUp(a, act, t)).toBe(1);
  });

  it('pressed with the legs crossed at speed and told to stop, it plants out of its steps at once (the lead foot coming round is the brake step)', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 0.45, 0);
    let t = 0;
    let pressed = -1;
    let takeoff = -1;
    for (; t < 3 && takeoff < 0; t += DT) {
      a.cmd.netSteps = 'approach';
      a.cmd.blockArms = 'swing';
      if (pressed < 0) moveTo(a, 8, 0.45, { face: 0, arrive: 0.3 });
      else stop(a, 0);
      if (pressed < 0 && Math.abs(a.vel.x) > 4 && a.netFeet.crossed && a.canJump()) {
        a.jumpPress();
        a.jumpRelease();
        pressed = t;
      }
      a.step(DT, t);
      if (a.state === 'air') takeoff = t;
    }
    expect(pressed).toBeGreaterThan(0);
    // the lead foot comes round and the plant brakes it, at once
    expect(takeoff - pressed).toBeLessThan(NET_STEPS.step.round.time + 0.25);
  });

  // The last step before a block jump is its plant: a blocker who knows when it will jump does not
  // start a crossover it cannot finish by then (the trail foot over, the lead foot round: about half
  // a second, Hernández-Hernández et al. 2020). With less time than that left it steps its lead foot
  // and closes to it, and the press plants at once. (Before: it crossed over again just before its
  // jump, and waited up to half a second for its legs, its hands late to the ball.)
  it('told when it will jump, it runs into it: its last crossover is quicker to fit, it never shuffles, and the press plants at once', () => {
    // (restated, PR 212: it used to step and close, and step and close again, when a crossover did
    // not fit: a shuffle. The owner, who plays: "shuffling is always slower than the footwork for a
    // swing block, it is missing the opening and running steps")
    for (const kind of ['cross', 'approach'] as const) {
      for (const jumpAt of [0.9, 1.0, 1.1, 1.2, 1.3, 1.4]) {
        const a = new Athlete('MB', 1);
        a.place(0, 0.45, 0);
        let pressed = -1;
        let takeoff = -1;
        let lateCross = false;
        const steps: string[] = [];
        const S = NET_STEPS.step;
        const cycle = (kind === 'approach' ? S.stride.time : S.cross.time) + S.round.time;
        for (let t = 0; t < 3 && takeoff < 0; t += DT) {
          a.cmd.netSteps = kind;
          a.cmd.blockArms = 'swing';
          a.cmd.plantIn = jumpAt - t;
          if (a.state === 'ground') moveTo(a, 8, 0.45, { face: 0, arrive: 0.3 });
          const before = a.netFeet.crossovers;
          const lastBefore = a.netFeet.last;
          if (pressed < 0 && t >= jumpAt && a.canJump()) {
            a.jumpPress();
            a.jumpRelease();
            pressed = t;
          }
          a.step(DT, t);
          // (a crossover it starts fits before the press at its quickest)
          if (a.netFeet.crossovers > before && jumpAt - t < cycle * NET_STEPS.quickest - DT) lateCross = true;
          if (a.netFeet.last !== lastBefore && a.netFeet.last) steps.push(a.netFeet.last);
          if (a.state === 'air') takeoff = t;
        }
        const tag = `${kind}, jump at ${jumpAt}: ${steps.join(' ')}`;
        expect(pressed, tag).toBeGreaterThan(0);
        expect(lateCross, tag).toBe(false);
        // it opens and crosses over, and never steps again after a close: no shuffle
        expect(steps[0], tag).toBe('open');
        expect(steps.includes('cross'), tag).toBe(true);
        for (let i = 1; i < steps.length; i++) expect(steps[i - 1] === 'close', tag).toBe(false);
        // not tangled at the press: no wait for the legs, only the plant
        expect(takeoff - pressed, tag).toBeLessThan(PLAYER.loadMax + DT);
      }
    }
  });

  it('pressed in the middle of a run, the plant is the next step: the lead foot comes round and it goes, it never crosses over again', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 0.45, 0);
    let t = 0;
    let pressed = -1;
    let crossovers = -1;
    let takeoff = -1;
    for (; t < 3 && takeoff < 0; t += DT) {
      a.cmd.netSteps = 'cross';
      a.cmd.blockArms = 'traditional';
      // (it keeps running: whoever presses, the feet have to stop for the plant)
      if (a.state === 'ground') moveTo(a, 8, 0.45, { face: 0, arrive: 0.3 });
      if (pressed < 0 && a.netFeet.crossovers >= 1 && a.netFeet.crossing && a.canJump()) {
        a.jumpPress();
        a.jumpRelease();
        pressed = t;
        crossovers = a.netFeet.crossovers;
      }
      a.step(DT, t);
      if (a.state === 'air') takeoff = t;
    }
    expect(pressed).toBeGreaterThan(0);
    expect(a.netFeet.crossovers).toBe(crossovers);
    // the crossover in the air lands, the lead foot comes round, the plant
    expect(takeoff - pressed).toBeLessThan(NET_STEPS.step.cross.time + NET_STEPS.step.round.time + PLAYER.loadMax);
  });
});
