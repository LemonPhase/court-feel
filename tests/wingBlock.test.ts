import { describe, expect, it } from 'vitest';
import { AI, NET_STEPS, BALL, COURT, PLAYER, SIM } from '../src/config';
import { wrapAngle } from '../src/core/mathx';
import { predictJump } from '../src/game/approach';
import { Athlete } from '../src/game/athlete';
import { netTop } from '../src/game/netSteps';
import { LANES, SETTER_TARGET } from '../src/game/plays';
import { Simulation } from '../src/game/simulation';
import type { V3 } from '../src/physics/ball';
import { solveApex, solveFixedTime } from '../src/physics/solve';
import { BlockerBrain, wingSpot } from '../src/ai/blocker';
import { watchHitter } from '../src/ai/read';
import { Scout } from '../src/ai/scout';
import { NO_HOOKS } from './simHooks';

const DT = 1 / SIM.hz;
/** the other team: we (the home side, +z) block their attack */
const THEM = -1 as const;
const NO_SPIN: V3 = { x: 0, y: 0, z: 0 };
/** where their hitter meets a set: on its way down through this height */
const MEET = 3.25;

/**
 * Our Mini Rally pin blockers (`BlockerBrain.wing`, as TeamAI makes them) against their set, in a
 * real simulation built with no browser: they read its ball, its clock and its random stream. Each
 * wing starts at its base spot at the net (x = ±3); with `midX`, our middle stands at the net there
 * (it does not move along it, and jumps when a set's `midPresses` say). `pin(x)` is one of their pin
 * hitters, waiting at their pin; a set `by` them is theirs (the wings see who it is for).
 */
function net(seed = 1, midX: number | null = null, wing = true) {
  const sim = new Simulation(NO_HOOKS);
  sim.rng.reseed(seed);
  const mid = new Athlete('MB', 1);
  mid.place(midX ?? 0, midX === null ? 3 : 0.45, 0);
  const reads = new Map<Athlete, number>();
  // our team's scouting report: the team watches every spike of theirs (as TeamAI does), the wings read it
  const scout = new Scout();
  let by: Athlete | null = null;
  const blocker = (x: number) => {
    const a = new Athlete(x > 0 ? 'OPP' : 'OH', 1);
    a.place(x, 0.45, 0);
    const brain = Object.assign(new BlockerBrain(a, x), { wing, mate: () => mid, setTo: () => by, reads, scout });
    const presses: number[] = [];
    /**
     * how far it turned from facing the net while moving along it, its speed along the net as it
     * planted and its fastest on the floor, the footwork its feet stepped while moving, the moments
     * in the air its hands went further away from the ball, when it left the floor and when its jump
     * topped out (-1: it never went up)
     */
    const run = { turn: 0, pressVx: 0, top: 0, steps: new Set<string>(), away: 0, peak: -1, take: -1 };
    return { a, brain, presses, run };
  };
  const wings = [blocker(3), blocker(-3)];
  const setter = new Athlete('S', THEM);
  const pin = (x: number) => {
    const h = new Athlete(x > 0 ? 'OPP' : 'OH', THEM);
    h.place(x, -3.5, Math.PI);
    // (on the court, where our blockers can see them)
    sim.athletes.push(h);
    return h;
  };

  /**
   * their set from their setter's hands to `to` (x along the net, z off it on their side), met on
   * the way down at MEET by `to.by` (when given), who jumps to meet it there: `late` s later than
   * that (early when below 0), or not at all (`still`); `apexAbove` over it, or in `flight` s. The
   * set is for `to.for` (the hitter our wings see it go to), `to.by` when not given. Our middle
   * presses for a jump at each of `midPresses(onTime)`, given when it would press to block on time
   */
  const set = (
    to: { x: number; off: number; by?: Athlete; for?: Athlete; late?: number; still?: boolean },
    shape: { apexAbove?: number; flight?: number },
    midPresses: (onTime: number, setT: number) => number[] = () => [],
  ) => {
    by = to.for ?? to.by ?? null;
    for (const w of wings) {
      w.presses.length = 0;
      w.run.turn = 0;
      w.run.top = 0;
      w.run.steps.clear();
      w.run.away = 0;
      w.run.peak = -1;
      w.run.take = -1;
    }
    const from = { x: SETTER_TARGET.x * THEM, y: 2.5, z: SETTER_TARGET.z * THEM };
    const target = { x: to.x, y: MEET, z: to.off * THEM };
    const v = { x: 0, y: 0, z: 0 };
    if (shape.flight) solveFixedTime(from, target, shape.flight, NO_SPIN, v);
    else solveApex(from, target, MEET + (shape.apexAbove ?? 1.45), NO_SPIN, v);
    sim.ball.launch(from, v, NO_SPIN, 0, sim.simTime);
    sim.ball.lastTouch = { athlete: setter, kind: 'set', t: sim.simTime, side: THEM };
    const pred = sim.ball.ensurePrediction(sim.env);
    let tc = pred.descendThrough(MEET, sim.simTime);
    if (tc < 0) tc = pred.apex().t;
    // (where the ball really is at the hit: the flight has drag, it is not quite on `to`)
    const ball = pred.posAt(tc, { x: 0, y: 0, z: 0 });
    const at = new Map<Athlete, { state: string; x: number; reach: number; hands: number }>();
    const was = new Map<Athlete, string>();
    const startX = new Map(wings.map((w) => [w.a, w.a.pos.x]));
    // (as BlockerBrain times a block: the hands at the top 0.12 s after the hit)
    const vy = Math.sqrt(2 * BALL.gravity * mid.jumpMax * mid.stats.standingJumpFrac * 1.1);
    const onTime = tc + 0.12 - (vy / BALL.gravity + 0.05) - PLAYER.loadMin;
    const presses = midPresses(onTime, sim.simTime);
    // their hitter comes in and jumps for it, at the top as it is met (a blocker goes up after the
    // hitter it sees: BlockerBrain)
    const hitter = to.by ?? null;
    const home = hitter ? { x: hitter.pos.x, z: hitter.pos.z } : null;
    // (where and when a jump from under the ball puts their hand at the top: they take off so it
    // is on the ball at the hit)
    let jumpAt = { x: 0, z: 0, t: Infinity, H: 0 };
    if (hitter) {
      // (its top, timed from the press: seen once it is in the air, where the jump is known)
      const probe = (H: number) => {
        hitter.place(ball.x, ball.z, Math.PI);
        hitter.hop(H);
        let t = 0;
        while (hitter.state !== 'air') hitter.step(DT, sim.simTime + (t += DT));
        return predictJump(hitter, sim.simTime + t)!;
      };
      // (an attack jump: high enough to meet it there)
      const H = hitter.jumpMax + ball.y - probe(hitter.jumpMax).contact.y;
      const top = probe(H);
      jumpAt = {
        x: 2 * ball.x - top.contact.x,
        z: 2 * ball.z - top.contact.z,
        t: to.still ? Infinity : tc - (top.t - sim.simTime) + (to.late ?? 0),
        H,
      };
      hitter.place(home!.x, home!.z, Math.PI);
    }
    while (sim.simTime < tc + 0.3) {
      sim.simTime += DT;
      sim.ball.step(DT, sim.env, sim.simTime);
      if (hitter && hitter.state === 'ground' && sim.simTime + DT / 2 >= jumpAt.t) {
        hitter.place(jumpAt.x, jumpAt.z, Math.PI);
        hitter.hop(jumpAt.H);
      }
      hitter?.step(DT, sim.simTime);
      if (presses.length && sim.simTime >= presses[0] && mid.canJump()) {
        presses.shift();
        mid.jumpPress();
        mid.jumpRelease();
      }
      mid.step(DT, sim.simTime);
      for (const w of wings) {
        const reach = w.a.reachX;
        w.brain.step(DT, sim);
        w.a.step(DT, sim.simTime);
        const toBall = to.x - w.a.pos.x;
        // (clearly past the ball's line: its read of it is good to a few cm)
        if (
          w.a.state === 'air' &&
          sim.simTime <= tc &&
          Math.abs(toBall) > 0.05 &&
          w.a.reachX * toBall < 0 &&
          (w.a.reachX - reach) * toBall < 0
        )
          w.run.away++;
        if (w.a.state === 'load' && was.get(w.a) !== 'load') {
          w.presses.push(sim.simTime);
          w.run.pressVx = w.a.vel.x;
        }
        if (w.a.state === 'air' && w.a.vel.y <= 0 && w.run.peak < 0) w.run.peak = sim.simTime;
        if (w.a.state === 'air' && w.run.take < 0) w.run.take = sim.simTime;
        if (w.a.state === 'ground' && Math.abs(w.a.vel.x) > 0.3) w.run.turn = Math.max(w.run.turn, Math.abs(wrapAngle(w.a.yaw)));
        if (w.a.state === 'ground') w.run.top = Math.max(w.run.top, Math.abs(w.a.vel.x));
        if (w.a.state === 'ground' && Math.abs(w.a.vel.x) > 0.3 && w.a.netFeet.on) w.run.steps.add(w.a.netFeet.stepping);
        was.set(w.a, w.a.state);
        if (sim.simTime >= tc && sim.simTime < tc + DT)
          at.set(w.a, { state: w.a.state, x: w.a.pos.x, reach: w.a.reachX, hands: w.a.pos.x + w.a.reachX });
      }
    }
    // (and back to where they came from, for the next set)
    if (hitter && home) hitter.place(home.x, home.z, Math.PI);
    return { tc, at, startX, onTime, hitterPress: jumpAt.t, ball };
  };
  /** the rally goes on (the ball passed on their side): our blockers come down and go back to their spots */
  const rest = () => {
    sim.ball.lastTouch = { athlete: setter, kind: 'pass', t: sim.simTime, side: THEM };
    for (let t = 0; t < 3; t += DT) {
      sim.simTime += DT;
      // (the ball goes with the clock, as in the game's step: the next set's flight is dated from it)
      sim.ball.step(DT, sim.env, sim.simTime);
      mid.step(DT, sim.simTime);
      for (const w of wings) {
        w.brain.step(DT, sim);
        w.a.step(DT, sim.simTime);
      }
    }
  };
  /**
   * their hitter `h` hits the set they met at `to`: down the line, or angled in across our court; or
   * to land at `landX` (a `tip` lands it short)
   */
  const spike = (h: Athlete, to: { x: number; off: number }, cross: boolean, landX?: number, kind: 'spike' | 'tip' = 'spike') => {
    const from = { x: to.x, y: MEET, z: to.off * THEM };
    const land = { x: landX ?? (cross ? -Math.sign(to.x) * 2.5 : to.x), z: kind === 'tip' ? 2 : 7 };
    const flat = Math.hypot(land.x - from.x, land.z - from.z);
    const t = flat / 20;
    const v = { x: (land.x - from.x) / t, y: (0.5 * BALL.gravity * t * t - MEET) / t, z: (land.z - from.z) / t };
    sim.ball.launch(from, v, NO_SPIN, 0, sim.simTime);
    sim.ball.lastTouch = { athlete: h, kind, t: sim.simTime, side: THEM };
    for (let i = 0; i < 3; i++) {
      sim.simTime += DT;
      sim.ball.step(DT, sim.env, sim.simTime);
      scout.watch(sim, 1);
      for (const w of wings) w.brain.step(DT, sim);
    }
  };
  return { sim, wings, set, rest, pin, spike, reads, scout, crossReads: scout.cross, right: wings[0], left: wings[1] };
}

describe('where a pin blocker goes up (Mini Rally, AI.wing)', () => {
  it('on its hitter wherever it hits from, inside or out: square on the ball against a hitter it does not know, out to the antenna at most', () => {
    expect(wingSpot(4.0, 0.9, 1)).toBeCloseTo(4.0, 9);
    expect(wingSpot(-4.0, 0.9, -1)).toBeCloseTo(-4.0, 9);
    // a hitter 1.2 m inside the pin's base spot: the pin goes in with it
    expect(wingSpot(1.8, 0.9, 1)).toBeCloseTo(1.8, 9);
    // a set wide of the antenna: the ball has to come back inside it
    expect(wingSpot(5.2, 0.9, 1)).toBeCloseTo(AI.wing.outMax, 9);
    expect(AI.wing.outMax).toBeLessThan(COURT.halfWidth);
  });

  it('against a hitter who hits line it takes the line, against one who hits cross it takes the cross; the ball always on its hands', () => {
    // their outside on our right, their opposite on our left
    expect(wingSpot(4.0, 0.9, 1, null, 0)).toBeCloseTo(4.0 + AI.defence.shade, 9);
    expect(wingSpot(4.0, 0.9, 1, null, 1)).toBeCloseTo(4.0 - AI.defence.shade, 9);
    expect(wingSpot(-4.0, 0.9, -1, null, 0)).toBeCloseTo(-4.0 - AI.defence.shade, 9);
    expect(wingSpot(-4.0, 0.9, -1, null, 1)).toBeCloseTo(-4.0 + AI.defence.shade, 9);
    // a hitter who mixes them: in between
    expect(wingSpot(4.0, 0.9, 1, null, 0.25)).toBeCloseTo(4.0 + AI.defence.shade / 2, 9);
    // however far it shades, the ball is inside its hands
    expect(AI.defence.shade).toBeLessThan(AI.defence.handHalf);
    // and never past the antenna
    expect(wingSpot(4.2, 0.9, 1, null, 0)).toBeCloseTo(AI.wing.outMax, 9);
  });

  it('an inside ball on its half: beside the middle, a double block', () => {
    expect(wingSpot(1.0, 0.8, 1)).toBeCloseTo(1.0 + AI.middle.closeGap, 9);
  });

  it('the pipe: both wings close beside the middle, whichever half it is hit on', () => {
    const x = LANES.L.x;
    expect(wingSpot(x, LANES.L.z, 1)).toBeCloseTo(x + AI.middle.closeGap, 9);
    expect(wingSpot(x, LANES.L.z, -1)).toBeCloseTo(x - AI.middle.closeGap, 9);
  });

  it('beside the middle it closes on our middle where it is at the net, hands to hands, not on the ball', () => {
    expect(wingSpot(LANES.L.x, LANES.L.z, 1, 0.3)).toBeCloseTo(0.3 + AI.middle.closeGap, 9);
    expect(wingSpot(1.0, 0.8, 1, 0.7)).toBeCloseTo(0.7 + AI.middle.closeGap, 9);
    // its own hitter's pin set: on the hitter, wherever the middle is (never closing the gap to it)
    expect(wingSpot(4.0, 0.9, 1, 0.3)).toBeCloseTo(4.0, 9);
    expect(wingSpot(4.0, 0.9, 1, 3.4, 0)).toBeCloseTo(4.0 + AI.defence.shade, 9);
  });

  it('an attack on the other half of the net is not its block (the other wing, or the middle alone)', () => {
    expect(wingSpot(-4.0, 0.9, 1)).toBeNull();
    expect(wingSpot(-1.0, 0.8, 1)).toBeNull();
  });
});

describe('our pin blockers against their set (Mini Rally)', () => {
  // A pin blocker along the net goes at a blocker's pace (NET_STEPS: 3 m in 1.1-1.2 s to the take-off,
  // Ficklin et al. 2014), not at a sprint: on a pipe, hit 1.2 s after the set, the wing 2 m from its
  // spot beside the middle gets there; the one nearly 3 m away gets there late, or too late (issue #208).
  it('on a pipe both wings close beside the middle: the near one is up as it is hit, the far one up late or too late, never before it', () => {
    let farUp = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      const r = s.set({ x: LANES.L.x, off: LANES.L.z }, { apexAbove: LANES.L.apexAbove });
      for (const w of s.wings) {
        const spot = wingSpot(LANES.L.x, LANES.L.z, Math.sign(r.startX.get(w.a)!))!;
        const at = r.at.get(w.a)!;
        expect(w.presses.length).toBe(1);
        // the pipe is a little to our left of the middle of the net: the left wing is nearer
        const near = w === s.left;
        if (near) {
          expect(w.presses[0]).toBeLessThan(r.tc);
          expect(at.state).toBe('air');
        }
        if (at.state !== 'air') continue;
        if (!near) farUp++;
        // in front of the pipe with the middle: its hands within an arm of the spot
        expect(Math.abs(at.hands - spot)).toBeLessThan(AI.wing.lateReach - AI.middle.reach + 0.3);
      }
    }
    expect(farUp).toBeGreaterThanOrEqual(2);
  });

  it('on a pipe the near wing closes on our middle, hands to hands, whatever its read of the set; the far one gets there late or near', () => {
    const midX = LANES.L.x;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed, midX);
      const r = s.set({ x: LANES.L.x, off: LANES.L.z }, { apexAbove: LANES.L.apexAbove }, (onTime) => [onTime]);
      // the pipe is a little to our right of the middle of the net: the left wing is nearer
      const near = r.at.get(s.left.a)!;
      const far = r.at.get(s.right.a)!;
      expect(near.state).toBe('air');
      expect(Math.abs(near.hands - (midX - AI.middle.closeGap))).toBeLessThan(AI.defence.handHalf);
      expect(far.state).toBe('air');
      expect(Math.abs(far.hands - (midX + AI.middle.closeGap))).toBeLessThan(AI.wing.lateReach - AI.middle.reach);
    }
  });

  it('a block goes up together: beside the middle the wings jump with it, within a step', () => {
    const midX = LANES.L.x;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed, midX);
      let midT = 0;
      s.set({ x: LANES.L.x, off: LANES.L.z }, { apexAbove: LANES.L.apexAbove }, (onTime) => [(midT = onTime)]);
      // the near wing is there in time: it goes with the middle, within a step (crossing over as the
      // middle goes, it plants on the step that uncrosses its legs: NET_STEPS); the far one with it, or
      // as soon as it gets there
      expect(Math.abs(s.left.presses[0] - midT)).toBeLessThan(NET_STEPS.step.round.time);
      expect(s.right.presses[0]).toBeGreaterThanOrEqual(midT - DT);
    }
  });

  it('a middle late on the pipe (up with another hitter first) takes the whole block up late: the wings wait for it, still rising at the hit', () => {
    const midX = LANES.L.x;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed, midX);
      let again = 0;
      const r = s.set({ x: LANES.L.x, off: LANES.L.z }, { apexAbove: LANES.L.apexAbove }, (onTime, setT) => [
        setT + 0.05,
        (again = onTime + 0.25),
      ]);
      for (const w of s.wings) {
        expect(w.presses.length).toBe(1);
        expect(w.presses[0]).toBeGreaterThanOrEqual(again - DT);
        // the far wing, nearly 3 m away, is too late to go before the hit anyway (see above)
        if (w === s.right) continue;
        expect(w.presses[0]).toBeLessThan(r.tc);
        // a beat behind: not at the top of the jump when the pipe is hit
        expect(r.at.get(w.a)!.state === 'load' || w.a.vel.y > 0 || r.at.get(w.a)!.state === 'air').toBe(true);
      }
    }
  });

  it('beside a middle that does not go, a wing waits a moment for it, then goes on its own before the hit', () => {
    const midX = LANES.L.x;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed, midX);
      const r = s.set({ x: LANES.L.x, off: LANES.L.z }, { apexAbove: LANES.L.apexAbove });
      expect(s.left.presses.length).toBe(1);
      expect(s.left.presses[0]).toBeGreaterThan(r.onTime + AI.wing.wait / 2);
      expect(s.left.presses[0]).toBeLessThanOrEqual(r.tc + DT);
    }
  });

  it('a high ball set well inside the pin blocker: it follows the hitter in and is up at the hit, over the spot', () => {
    // 1.8 m in from the right pin's base spot (it never went more than 1.3 m along the net before)
    const x = 1.2;
    const spot = wingSpot(x, 0.9, 1)!;
    let off = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      const r = s.set({ x, off: 0.9 }, { apexAbove: 1.8 });
      const at = r.at.get(s.right.a)!;
      expect(s.right.presses.length).toBe(1);
      expect(at.state).toBe('air');
      expect(r.startX.get(s.right.a)! - at.x).toBeGreaterThan(0.6);
      off += Math.abs(at.hands - spot) / 6;
      // the left pin: not its half, it stays home and down
      expect(s.left.presses.length).toBe(0);
    }
    // over the spot, give or take its read of the set
    expect(off).toBeLessThan(0.45);
  });

  it('late on a fast set inside it, the pin still goes up from where it got to and reaches sideways for it (a side block)', () => {
    const x = 1.3;
    const spot = wingSpot(x, 0.8, 1)!;
    let reached = 0;
    let up = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      const r = s.set({ x, off: 0.8 }, { flight: 0.75 });
      const at = r.at.get(s.right.a)!;
      expect(s.right.presses.length).toBe(1);
      // a 0.75 s set 1.1 m in: up before the hit most times, from short of the spot (it ran in, it is
      // not there yet); now and then too late for that (a blocker's pace along the net, NET_STEPS)
      if (s.right.presses[0] >= r.tc) {
        expect(at.x).toBeGreaterThan(spot);
        continue;
      }
      up++;
      expect(at.state).toBe('air');
      expect(at.x).toBeGreaterThan(spot);
      // the hands go in towards it, an arm's length at most
      expect(at.reach).toBeLessThanOrEqual(0);
      expect(at.reach).toBeGreaterThanOrEqual(-AI.middle.reach - 1e-9);
      if (at.reach < -0.15) reached++;
    }
    expect(up).toBeGreaterThanOrEqual(3);
    expect(reached).toBeGreaterThanOrEqual(up - 1);
  });

  it('an inside ball on its half it can get near enough to block in time, it goes for, a crossover if it is a long way; one it cannot, it leaves to the middle', () => {
    // their 2 in front of the setter, met at the middle of the net or a little our way of it, from a
    // quick (just over the hitter's hand) to a high one: our right pin is 2-3 m from its spot
    // beside the middle. It goes when it can be in the air within lateReach of its spot at the hit
    // (a forced run, below, says when that is); it never runs at one and arrives too late to go up.
    // (A blocker who reads well: a poor one's misread and late jump are its own, not its legs.)
    // Its cross-step plants as the lead foot comes round (NET_STEPS), and how long a press waits on
    // its crossed legs hangs on where in its step it is, which nobody plans from 2 m away: a ball
    // whose forced take-off is within `line` s of the hit is too close to call, and only the clear
    // ones are counted (issue #208: restated from main's press-by-loadMin count for this footwork)
    const line = 0.1;
    let went = 0;
    let lateRuns = 0;
    let stayed = 0;
    let wrong = 0;
    for (const x of [0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.4]) {
      for (const apexAbove of [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.7, 0.85, 1.0, 1.2]) {
        for (let seed = 1; seed <= 3; seed++) {
          const s = net(seed);
          s.right.brain.skill = 1;
          const r = s.set({ x, off: 0.7 }, { apexAbove });
          const w = s.right;
          const spot = wingSpot(r.ball.x, 0.7, 1)!;
          const at = r.at.get(w.a)!;
          const tried = Math.abs(at.x - r.startX.get(w.a)!) > 0.15 || w.presses.length > 0;
          // could it have? The same set, the same wing, told to go whatever it thinks
          const f = net(seed);
          f.right.brain.skill = 1;
          Object.defineProperty(f.right.brain, 'helps', { get: () => true, set: () => {}, configurable: true });
          const fr = f.set({ x, off: 0.7 }, { apexAbove });
          const fat = fr.at.get(f.right.a)!;
          // (in the air at the hit, within lateReach of its spot)
          const could = fat.state === 'air' && Math.abs(fat.x - spot) <= AI.wing.lateReach;
          const clear = f.right.run.take < 0 || Math.abs(f.right.run.take - fr.tc) > line;
          if (tried) went++;
          if (tried !== could) wrong++;
          if (clear && tried && !could) lateRuns++;
          if (clear && !tried && could) stayed++;
        }
      }
    }
    expect(went).toBeGreaterThan(100);
    // it never runs at a ball it clearly gets to too late (main's fix: it used to run at short ones)...
    expect(lateRuns).toBe(0);
    // ...and stays on few it could clearly have got up for (the ones it can only by jumping early
    // from a metre away, as its legs would be crossed at the last moment)
    expect(stayed).toBeLessThanOrEqual(16);
    // and with those too close to call: right on 5 in 6 of 240
    expect(wrong).toBeLessThanOrEqual(40);
  });

  it('a quick in front of the setter is the middle alone: the pin stays with its own hitter, no run and no jump', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      // met at the top of its arc, just over the hitter's hand
      const r = s.set({ x: 0.4, off: 0.7 }, { apexAbove: 0.05 });
      for (const w of s.wings) {
        expect(w.presses.length).toBe(0);
        expect(Math.abs(r.at.get(w.a)!.x - r.startX.get(w.a)!)).toBeLessThan(0.15);
      }
    }
  });
});

describe('our pin blockers on their pin hitter going inside, and closing in (Mini Rally, AI.wing)', () => {
  /** their outside's 2: in from our right pin, met 0.75 m from the middle of the net, 1.75 m past their setter */
  const TWO = { x: 0.75, off: 0.8 };
  const TWO_SHAPE = { apexAbove: 0.8 };

  it('its own hitter going inside where it did not expect it: the pin follows them in and goes up, moving in, its hands reaching for the ball', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      const r = s.set({ ...TWO, by: s.pin(4.3) }, TWO_SHAPE);
      const at = r.at.get(s.right.a)!;
      // never left standing at its base: in after them (late: it reacts late), and up before the hit
      expect(r.startX.get(s.right.a)! - at.x).toBeGreaterThan(0.3);
      expect(s.right.presses.length).toBe(1);
      expect(s.right.presses[0]).toBeLessThan(r.tc);
      expect(s.right.run.pressVx).toBeLessThan(-1);
      expect(at.reach).toBeLessThanOrEqual(0);
      // the other pin has its own hitter to watch
      expect(s.left.presses.length).toBe(0);
    }
  });

  it('a pin blocker learns their hitter: the first inside ball after a run of pin sets beats it; after a few more it is there with them', () => {
    let first = 0;
    let learned = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      const h = s.pin(4.3);
      for (let i = 0; i < 3; i++) {
        s.set({ x: 4.0, off: 0.9, by: h }, { apexAbove: 1.65 });
        s.rest();
      }
      expect(s.reads.get(h)).toBe(0);
      first += Math.abs(s.set({ ...TWO, by: h }, TWO_SHAPE).at.get(s.right.a)!.hands - TWO.x) / 6;
      s.rest();
      expect(s.reads.get(h)).toBeCloseTo(AI.wing.learn, 9);
      for (let i = 0; i < 3; i++) {
        s.set({ ...TWO, by: h }, TWO_SHAPE);
        s.rest();
      }
      expect(s.reads.get(h)!).toBeGreaterThan(0.8);
      learned += Math.abs(s.set({ ...TWO, by: h }, TWO_SHAPE).at.get(s.right.a)!.hands - TWO.x) / 6;
      // back at the pin, the read goes back the other way
      s.rest();
      const before = s.reads.get(h)!;
      s.set({ x: 4.0, off: 0.9, by: h }, { apexAbove: 1.65 });
      expect(s.reads.get(h)!).toBeCloseTo(before * (1 - AI.wing.learn), 9);
    }
    // its hands at the hit: well short of the ball the first time, on it (within a hand) once it knows
    expect(first).toBeGreaterThan(AI.defence.handHalf);
    expect(learned).toBeLessThan(first - 0.25);
  });

  it('their opposite crossing in front of the setter (an X): the pin blocker in front of them follows them across', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      // from our left pin to 0.6 m right of the middle of the net, past their setter
      const x = 0.6;
      const r = s.set({ x, off: 0.8, by: s.pin(-4.3) }, TWO_SHAPE);
      const at = r.at.get(s.left.a)!;
      // (a step behind them on this fast set: they run, it steps along the net, NET_STEPS)
      expect(at.x - r.startX.get(s.left.a)!).toBeGreaterThan(0.5);
      // (its body faces the net all the way: the hips turning into a crossover are drawn, not steered)
      expect(s.left.run.turn).toBeLessThanOrEqual(0.05);
      expect(at.reach).toBeGreaterThanOrEqual(0);
    }
  });

  it('a crossover runs into the plant: a pin blocker crossing a long way goes faster than its slide, never dropping into a slide', () => {
    // (restated for the footwork along the net, issue #208: a blocker's slide is NET_STEPS', not the
    // open-court side shuffle, which goes faster than a blocker's cross-step; and its plant is a
    // step, the lead foot coming round to brake it over its spot, so the speed it leaves the floor
    // with is the plant's, not the run's)
    let crossed = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      s.set({ x: 0.6, off: 0.8, by: s.pin(-4.3) }, TWO_SHAPE);
      // (on this fast set it is a step behind them: it goes up late, still moving in)
      if (s.left.presses.length === 0) continue;
      crossed++;
      const a = s.left.a;
      expect(s.left.run.top).toBeGreaterThan(netTop('slide', a.stats, a.netBody, 1) * 1.2);
      expect(s.left.run.steps.has('slide')).toBe(false);
    }
    expect(crossed).toBeGreaterThan(2);
  });

  it('a crossover from a standing start stays a cross-step as it gets going: it never drops into a slide part way', () => {
    // their 2 in the middle of the net, high enough for our right pin to get there: 2.2 m from its
    // spot beside the middle, it crosses over. Its cross-step (NET_STEPS) gets up to well over its
    // slide's speed, the feet crossing all the way, the body square to the net (pins stay square:
    // the hips turn, drawn; restated from main's turned run, issue #208), before it plants
    for (let seed = 1; seed <= 3; seed++) {
      const s = net(seed);
      // (a blocker who reads it at once)
      s.right.brain.skill = 1;
      s.set({ x: 0.2, off: 0.7 }, { apexAbove: 1.0 });
      const w = s.right;
      expect(w.presses.length).toBe(1);
      expect(w.run.top).toBeGreaterThan(netTop('slide', w.a.stats, w.a.netBody, 1) * 1.2);
      expect([...w.run.steps]).toEqual(['cross']);
      expect(w.run.turn).toBeLessThanOrEqual(0.05);
    }
  });

  it('in the air a pin blocker never reaches away from the ball (drifted past it, its hands come back to it)', () => {
    const sets = [
      { to: { x: 4.0, off: 0.9 }, shape: { apexAbove: 1.65 } },
      { to: { x: 2.1, off: 0.8 }, shape: { apexAbove: 0.75 } },
      { to: { x: 1.3, off: 0.8 }, shape: { flight: 0.75 } },
      { to: { x: 0.75, off: 0.8 }, shape: TWO_SHAPE },
      { to: { x: LANES.L.x, off: LANES.L.z }, shape: { apexAbove: LANES.L.apexAbove } },
    ];
    let up = 0;
    for (let seed = 1; seed <= 8; seed++)
      for (const own of [false, true])
        for (const { to, shape } of sets) {
          const s = net(seed, seed % 2 ? LANES.L.x : null);
          const r = s.set({ ...to, by: own ? s.pin(4.3) : undefined }, shape, (onTime) => [onTime]);
          for (const w of s.wings) {
            const at = r.at.get(w.a)!;
            if (at.state !== 'air') continue;
            up++;
            expect(w.run.away).toBe(0);
            expect(at.reach * (to.x - at.x)).toBeGreaterThan(-0.05);
          }
        }
    // (enough of them up to say so: fewer than before issue #208, the blockers along the net being slower)
    expect(up).toBeGreaterThan(60);
  });

  it('on a pipe the pin blockers face the net all the way in (never a turn and a run) and jump still moving in, their hands into the middle', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed, LANES.L.x);
      const r = s.set({ x: LANES.L.x, off: LANES.L.z }, { apexAbove: LANES.L.apexAbove }, (onTime) => [onTime]);
      for (const w of s.wings) {
        const inward = -Math.sign(r.startX.get(w.a)!);
        expect(w.run.turn).toBeLessThanOrEqual(0.05);
        expect(w.run.pressVx * inward).toBeGreaterThan(1);
        expect(r.at.get(w.a)!.reach * inward).toBeGreaterThan(0);
      }
    }
  });
});

describe('our pin blockers block their hitter, and scout where they hit (Mini Rally, AI.wing.scout)', () => {
  const OUT = { x: 4.0, off: 0.9 };
  const HIGH = { apexAbove: 1.65 };

  it('on a pin set it blocks the hitter: square on a hitter it does not know, its hands on the ball at the hit, never reaching in to the middle', () => {
    // a blocker that reads the set well (skill 1): where its hands are at the hit is where it means
    // to block, not what is left of a poor read (a poor blocker's read: its own fact, below)
    let off = 0;
    let n = 0;
    for (let seed = 1; seed <= 8; seed++)
      for (const x of [OUT.x, -OUT.x]) {
        const s = net(seed, x > 0 ? 3.4 : -3.4);
        for (const w of s.wings) w.brain.skill = 1;
        const r = s.set({ x, off: OUT.off, by: s.pin(x > 0 ? 4.3 : -4.3) }, HIGH, (onTime) => [onTime]);
        const at = r.at.get((x > 0 ? s.right : s.left).a)!;
        expect(at.state).toBe('air');
        // towards the middle of the net is in (> 0): its hands are not on their way to its middle
        const inward = -Math.sign(x) * (at.hands - x);
        expect(inward).toBeLessThan(AI.defence.handHalf / 2);
        off += Math.abs(at.hands - x);
        n++;
      }
    // on the ball, give or take its read
    expect(off / n).toBeLessThan(0.12);
  });

  it('it scouts their hitter: after a run of line shots it takes the line, after a run of cross shots the cross, its hands with it at the hit', () => {
    let line = 0;
    let cross = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = net(seed);
      const h = s.pin(4.3);
      // one line shot: the read goes `scout` of the way to line, from not knowing
      s.set({ ...OUT, by: h }, HIGH);
      s.spike(h, OUT, false);
      s.rest();
      expect(s.crossReads.get(h)).toBeCloseTo(AI.wing.scoutStart * (1 - AI.wing.scout), 9);
      for (let i = 0; i < 4; i++) {
        s.set({ ...OUT, by: h }, HIGH);
        s.spike(h, OUT, false);
        s.rest();
      }
      expect(s.crossReads.get(h)!).toBeLessThan(0.1);
      line += (s.set({ ...OUT, by: h }, HIGH).at.get(s.right.a)!.hands - OUT.x) / 6;
      s.rest();
      for (let i = 0; i < 6; i++) {
        s.set({ ...OUT, by: h }, HIGH);
        s.spike(h, OUT, true);
        s.rest();
      }
      expect(s.crossReads.get(h)!).toBeGreaterThan(0.9);
      cross += (s.set({ ...OUT, by: h }, HIGH).at.get(s.right.a)!.hands - OUT.x) / 6;
      // the other wing never went up: the set was not in front of it
      expect(s.left.presses.length).toBe(0);
    }
    // outside the ball (line) against the line hitter, inside it (cross) against the cross hitter
    expect(line).toBeGreaterThan(AI.defence.shade * 0.7);
    expect(cross).toBeLessThan(-AI.defence.shade * 0.7);
  });

  it('the team scouts each pin spike of theirs once, whoever of ours is at the net: you blocking there too', () => {
    const s = net(1);
    // you are at the net on both sides: no wing brain of ours watches the ball
    for (const w of s.wings) w.brain.enabled = false;
    const theirOpp = s.pin(-4.3);
    s.set({ x: -OUT.x, off: OUT.off, by: theirOpp }, HIGH);
    s.spike(theirOpp, { x: -OUT.x, off: OUT.off }, true);
    // watched on every step after it, it is still one shot: one write
    for (let i = 0; i < 5; i++) s.scout.watch(s.sim, 1);
    s.rest();
    expect(s.crossReads.get(theirOpp)).toBeCloseTo(AI.wing.scoutStart + AI.wing.scout * (1 - AI.wing.scoutStart), 9);
    expect(s.scout.crossOf(theirOpp)).toBe(s.crossReads.get(theirOpp));
  });

  it("a shot is line when it would land in our line digger's lane, angled in or not, and cross anywhere inside it", () => {
    const W = COURT.halfWidth;
    const lane = W - AI.defence.lineLane;
    // their outside, met at x = 4 on our right: angled in a little, still landing in the lane
    const s = net(1);
    const h = s.pin(4.3);
    s.spike(h, OUT, false, lane + 0.3);
    expect(s.crossReads.get(h)).toBeCloseTo(AI.wing.scoutStart * (1 - AI.wing.scout), 9);
    // out wide of the sideline: down the line too
    const wide = s.pin(4.3);
    s.spike(wide, OUT, false, W + 0.5);
    expect(s.crossReads.get(wide)).toBeLessThan(AI.wing.scoutStart);
    // just inside the lane, in the seam (zone 6): a coach calls that cross
    const seam = s.pin(4.3);
    s.spike(seam, OUT, false, lane - 0.3);
    expect(s.crossReads.get(seam)).toBeGreaterThan(AI.wing.scoutStart);
  });

  it('a tip or a middle attack is not a pin shot to read', () => {
    const s = net(1);
    const theirOH = s.pin(4.3);
    s.spike(theirOH, OUT, false, OUT.x, 'tip');
    expect(s.crossReads.has(theirOH)).toBe(false);
    const theirMid = s.pin(0.3);
    s.set({ x: 0.3, off: 0.7, by: theirMid }, { apexAbove: 0.3 });
    s.spike(theirMid, { x: 0.3, off: 0.7 }, true);
    s.rest();
    expect(s.crossReads.has(theirMid)).toBe(false);
  });

  it("a poor pin blocker's hands are further off the ball at the hit than a good one's", () => {
    // a high set to either pin, 60 seeds: how far its hands are from its line-up on the ball at the hit
    const off = (skill: number) => {
      let sum = 0;
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const x = seed % 2 ? OUT.x : -OUT.x;
        const s = net(seed, x > 0 ? 3.4 : -3.4);
        for (const w of s.wings) w.brain.skill = skill;
        const r = s.set({ x, off: OUT.off, by: s.pin(x > 0 ? 4.3 : -4.3) }, HIGH, (onTime) => [onTime]);
        const at = r.at.get((x > 0 ? s.right : s.left).a)!;
        sum += Math.abs(at.hands - wingSpot(x, OUT.off, Math.sign(x))!);
        n++;
      }
      return sum / n;
    };
    const poor = off(0);
    const good = off(1);
    // the good one is on the ball; the poor one about a hand-width off on average
    expect(good).toBeLessThan(0.05);
    expect(poor).toBeGreaterThan(AI.defence.handHalf * 0.75);
    expect(poor).toBeGreaterThan(good * 5);
  });
});

describe('our blockers block the hitter, not only the set (AI.hitterRead)', () => {
  // (a high ball to their outside, met at x = 4 on our right)
  const OUT = { x: 4.0, off: 0.9 };
  const HIGH = { apexAbove: 1.65 };
  it('a pin blocker goes up after their hitter: a hitter late on the set, it waits for their plant (not the ball), then goes', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const s = net(seed);
      // their hitter plants 0.3 s later than the set asks
      const r = s.set({ ...OUT, by: s.pin(4.3), late: 0.3 }, HIGH);
      expect(s.right.presses, `seed ${seed}`).toHaveLength(1);
      expect(s.right.presses[0], `seed ${seed}`).toBeGreaterThanOrEqual(r.hitterPress);
    }
  });

  it('their hitter never goes up for the set: nor does our pin blocker (there is nobody to block)', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const s = net(seed);
      s.set({ ...OUT, by: s.pin(4.3), still: true }, HIGH);
      expect(s.right.presses, `seed ${seed}`).toHaveLength(0);
    }
  });

  it('the set is for one hitter, another goes up for it: our pin blocker blocks the one who jumped, after their plant', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const s = net(seed);
      // (you, attacking a ball their setter set for a team-mate: the team-mate stays down)
      const r = s.set({ ...OUT, for: s.pin(4.3), by: s.pin(3.6) }, HIGH);
      expect(s.right.presses, `seed ${seed}`).toHaveLength(1);
      expect(s.right.presses[0], `seed ${seed}`).toBeGreaterThanOrEqual(r.hitterPress);
      expect(r.at.get(s.right.a)!.state, `seed ${seed}`).toBe('air');
    }
  });

  it("a drill's blocker fronting the hitter lines up square on them: at the hit its hands are on the ball, its misread of the set gone as the hitter came in", () => {
    let off = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = net(seed, null, false);
      const r = s.set({ ...OUT, by: s.pin(4.3) }, HIGH);
      const at = r.at.get(s.right.a)!;
      expect(at.state, `seed ${seed}`).toBe('air');
      off += Math.abs(at.hands - r.ball.x) / 30;
    }
    expect(off).toBeLessThan(AI.defence.handHalf / 2);
  });
});

describe('whom a blocker watches when the set is for someone else (AI.hitterRead.other)', () => {
  /**
   * A high ball to their outside (met on the way down at MEET), and one of theirs, `other`, who
   * jumps so their hand is on its flight `after` s after it leaves the setter's hands (they plant
   * before the set if need be, as a middle running the quick does). Returns whom our blocker
   * watches a moment before that hand meets the flight, the outside still on the floor.
   */
  const watched = (after: number) => {
    const sim = new Simulation(NO_HOOKS);
    const from = { x: SETTER_TARGET.x * THEM, y: 2.5, z: SETTER_TARGET.z * THEM };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: 4.0, y: MEET, z: -0.9 }, MEET + 1.65, NO_SPIN, v);
    const setter = new Athlete('S', THEM);
    sim.ball.launch(from, v, NO_SPIN, 0, sim.simTime);
    sim.ball.lastTouch = { athlete: setter, kind: 'set', t: sim.simTime, side: THEM };
    const pred = sim.ball.ensurePrediction(sim.env);
    const attackT = pred.descendThrough(MEET, sim.simTime);
    const there = pred.posAt(after, { x: 0, y: 0, z: 0 });
    const outside = new Athlete('OH', THEM);
    outside.place(4.3, -3.5, Math.PI);
    const other = new Athlete('MB', THEM);
    sim.athletes.push(outside, other);
    // their jump from a press at `p`: where its hand is at the top, and when
    const jump = (x: number, z: number, p: number) => {
      other.place(x, z, Math.PI);
      other.hop(other.jumpMax);
      let t = p;
      while (other.state !== 'air') other.step(DT, (t += DT));
      return { top: predictJump(other, t)!, t };
    };
    const a = jump(there.x, there.z, 0);
    // pressed so the hand is at the top, on the flight, `after` s into it (before the set if need be)
    const p = after - a.top.t;
    const b = jump(2 * there.x - a.top.contact.x, 2 * there.z - a.top.contact.z, p);
    const now = after - 0.05;
    for (let t = b.t; t + DT <= now;) other.step(DT, (t += DT));
    const out = { x: 0, y: 0, z: 0 };
    return { w: watchHitter(sim.athletes, 1, setter, outside, pred, now, out, attackT), other, outside };
  };

  it('a decoy whose hand meets the set as it leaves the setter is not the hitter: the blocker keeps on the one the set is for', () => {
    const r = watched(0.15);
    expect(r.w.hitter).toBe(r.outside);
  });

  it('one who goes up for it as it comes to be hit is the hitter, whoever the set was for', () => {
    const r = watched(1.2);
    expect(r.w.hitter).toBe(r.other);
  });
});

describe("the Spike Drill's middle, closing on its pin blocker", () => {
  /**
   * The drill's second blocker (a BlockerBrain from the middle of the net, closing `closeInside`
   * inside the attack) against a go to their outside: a fast set met at x = 4 on our right, by a
   * hitter who jumps for it on time. Returns its jumps and where its hands are at the hit.
   */
  const goBall = (seed: number) => {
    const sim = new Simulation(NO_HOOKS);
    sim.rng.reseed(seed);
    const a = new Athlete('MB', 1);
    a.place(0, 0.45, 0);
    const hitter = new Athlete('OH', THEM);
    hitter.place(4.3, -3.5, Math.PI);
    sim.athletes.push(hitter);
    const brain = Object.assign(new BlockerBrain(a, 0, 4.6), { closeInside: 0.6, setTo: () => hitter });
    const setter = new Athlete('S', THEM);
    const from = { x: SETTER_TARGET.x * THEM, y: 2.5, z: SETTER_TARGET.z * THEM };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: 4.0, y: MEET, z: -0.9 }, MEET + 0.45, NO_SPIN, v);
    sim.ball.launch(from, v, NO_SPIN, 0, sim.simTime);
    sim.ball.lastTouch = { athlete: setter, kind: 'set', t: sim.simTime, side: THEM };
    const pred = sim.ball.ensurePrediction(sim.env);
    const tc = pred.descendThrough(MEET, sim.simTime);
    const ball = pred.posAt(tc, { x: 0, y: 0, z: 0 });
    // their hitter: up so the hand is on the ball at the hit
    const probe = (x: number, z: number) => {
      hitter.place(x, z, Math.PI);
      hitter.hop(hitter.jumpMax);
      let t = 0;
      while (hitter.state !== 'air') hitter.step(DT, (t += DT));
      return predictJump(hitter, sim.simTime + t)!;
    };
    const top0 = probe(ball.x, ball.z);
    const jx = 2 * ball.x - top0.contact.x;
    const jz = 2 * ball.z - top0.contact.z;
    const top = probe(jx, jz);
    const pressAt = tc - (top.t - sim.simTime);
    hitter.place(4.3, -3.5, Math.PI);
    let pressed = false;
    const jumps: number[] = [];
    let atHit = { air: false, hands: 0, feet: 0 };
    while (sim.simTime < tc + 0.3) {
      sim.simTime += DT;
      sim.ball.step(DT, sim.env, sim.simTime);
      if (!pressed && sim.simTime + DT / 2 >= pressAt) {
        hitter.place(jx, jz, Math.PI);
        hitter.hop(hitter.jumpMax);
        pressed = true;
      }
      hitter.step(DT, sim.simTime);
      const was = a.state;
      brain.step(DT, sim);
      a.step(DT, sim.simTime);
      if (a.state === 'load' && was !== 'load') jumps.push(sim.simTime);
      if (sim.simTime >= tc && sim.simTime < tc + DT) atHit = { air: a.state === 'air', hands: a.pos.x + a.reachX, feet: a.pos.x };
    }
    return { jumps, atHit, tc };
  };

  // A go is hit 0.8 s after the set, 3.4 m from the middle of the net. The middle runs it flat out
  // (the sideways approach, issue #208), more than half way, and plants for a late block from as near
  // as it got: a run that fast takes its plant to brake, so it is off the floor a moment after the hit
  // (on main, slower, it was just off the floor at the hit).
  it('on a go it cannot get all the way there: it runs flat out and plants for a late block before the hit, off the floor a moment after it', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const r = goBall(seed);
      expect(r.jumps, `seed ${seed}`).toHaveLength(1);
      expect(r.jumps[0], `seed ${seed}`).toBeLessThan(r.tc);
      // more than half way when it is hit, short of the spot
      expect(r.atHit.feet, `seed ${seed}`).toBeGreaterThan(1.5);
      expect(r.atHit.feet, `seed ${seed}`).toBeLessThan(3.4 - AI.defence.handHalf);
    }
  });
});
