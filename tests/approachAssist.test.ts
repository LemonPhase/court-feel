import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sanitizeSettings } from '../src/app/settings';
import {
  ASSIST,
  CONTACT,
  DEFAULT_SETTINGS,
  HELP_LEVEL_IDS,
  HELP_LEVELS,
  PLAYER,
  RUN_RINGS,
  SIM,
  TIMING,
  type Settings,
} from '../src/config';
import { ghostTrack, isInsideRun, planToPoint, simulateApproach, type ApproachPlan } from '../src/game/approach';
import { ApproachAssist, rallyAttackPhase, type AttackTarget } from '../src/game/approachAssist';
import type { MiniRally } from '../src/game/modes/miniRally';
import type { SpikeDrill } from '../src/game/modes/spikeDrill';
import { laneFor, SET_PLAYS } from '../src/game/plays';
import { guideSpot, ringMet, RunCue, runRings } from '../src/game/runCue';
import { Athlete, FEET_OFF_NET } from '../src/game/athlete';
import { makeBall } from '../src/physics/ball';
import { BallPredictor } from '../src/physics/predict';
import { solveApex, solveFixedTime } from '../src/physics/solve';
import { idleIntent } from '../src/game/intent';
import { headlessGame } from './headlessGame';

/** an outside hitter at their run's start, facing the net */
function hitter(x = -4.85, z = 3.7, hand: 1 | -1 = 1): Athlete {
  const a = new Athlete('OH', 1);
  a.isUser = true;
  a.hand = hand;
  a.place(x, z, 0);
  return a;
}

/** a ball met over (x, 0.9) at the top of a full jump, `inT` s from now */
function contactAt(a: Athlete, x: number, inT: number): { contact: THREE.Vector3; tc: number } {
  return { contact: new THREE.Vector3(x, a.standReach - 0.16 + a.jumpMax, 0.9), tc: inT };
}

describe('the planner hands the player a run to follow', () => {
  it('a curved run across the court never becomes an inside broad jump for the player', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -1, 2.2);
    const dir = new THREE.Vector3(contact.x - a.pos.x, 0, contact.z - a.pos.z);
    const total = dir.length();
    // (the AI would take this run inside)
    expect(isInsideRun(dir.normalize(), 1, total)).toBe(true);
    const p = planToPoint(a, 0, contact, tc, 0, 0, undefined, 0, 'bend')!;
    expect(p.inside).toBe(false);
    expect(p.carry).toBe(PLAYER.plantCarry);
    expect(p.bend).not.toBe(0);
  });

  it("a player's run planned while they are still moving across the court is aimed off their momentum onto the spot", () => {
    const a = hitter(4.3, 3.6);
    a.vel.set(4.16, 0, -2.56);
    const { contact, tc } = contactAt(a, 4.05, 1.2);
    const p = planToPoint(a, 0, contact, tc, 0, 0, undefined, 0, 'bend')!;
    expect(p.error).toBeLessThan(0.15);
  });

  it('the ghost stands still until the run starts and ends where the plan plants', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -4.05, 2.2);
    const p = planToPoint(a, 0, contact, tc, 0, 0)!;
    const track = ghostTrack(a, p, 0);
    expect(track.length).toBeGreaterThan(10);
    for (const s of track) {
      if (s.t >= p.tStart - 1e-6) break;
      expect(s.moveX).toBe(0);
      expect(s.moveZ).toBe(0);
      expect(s.x).toBeCloseTo(a.pos.x, 6);
      expect(s.z).toBeCloseTo(a.pos.z, 6);
    }
    const plant = simulateApproach(a, 0, p.tStart, p.tPress, p.hold, p.dir, p.runYaw, p.airYaw, p.tPress, p.bend, p.total, p.carry);
    const last = track[track.length - 1];
    expect(Math.hypot(last.x - plant.pos.x, last.z - plant.pos.z)).toBeLessThan(0.02);
    expect(track.some((s) => s.sprint && Math.hypot(s.moveX, s.moveZ) > 0.9)).toBe(true);
  });
});

// ---------------------------------------------------------------- the assist

const DT = 1 / SIM.hz;
const NO_BALL = (): never => {
  throw new Error('no ball in these runs');
};
type Stick = (t: number, a: Athlete) => { x: number; z: number };
const IDLE: Stick = () => ({ x: 0, z: 0 });

/**
 * A hitter run for `sec` with the assist at `s`, the game's way: the seat's frame (the stick, then
 * the assist) once every two sim steps. `stick` is what the player holds.
 */
function runWith(a: Athlete, target: AttackTarget | null, s: number, sec: number, stick: Stick = IDLE) {
  const assist = new ApproachAssist();
  let t = 0;
  let steered = false;
  let firstPlan: ApproachPlan | null = null;
  let firstMove = -1;
  let topSpeed = 0;
  const at = new Map<number, { x: number; z: number }>();
  const start = a.pos.clone();
  for (let i = 0; i < SIM.hz * sec; i++) {
    if (i % 2 === 0) {
      const st = stick(t, a);
      a.cmd = { moveX: st.x, moveZ: st.z, sprint: Math.hypot(st.x, st.z) > 0.5, faceYaw: 0 };
      steered = assist.frame(a, a.cmd, target, s, t, NO_BALL) || steered;
      firstPlan ??= assist.plan;
    }
    t += DT;
    a.step(DT, t);
    if (firstMove < 0 && Math.hypot(a.pos.x - start.x, a.pos.z - start.z) > 0.01) firstMove = t;
    topSpeed = Math.max(topSpeed, a.speed);
    at.set(i, { x: a.pos.x, z: a.pos.z });
  }
  /** where the feet were at sim time `time` */
  const feetAt = (time: number) => at.get(Math.min(at.size - 1, Math.max(0, Math.round(time / DT) - 1)))!;
  return { a, steered, plan: firstPlan, firstMove, topSpeed, feetAt };
}

/** the plant of a plan, as its own body simulation has it */
function plantOf(a: Athlete, p: ApproachPlan, from: THREE.Vector3) {
  const b = hitter(from.x, from.z, a.hand);
  return simulateApproach(b, 0, p.tStart, p.tPress, p.hold, p.dir, p.runYaw, p.airYaw, p.tPress, p.bend, p.total, p.carry).pos.clone();
}

const towards =
  (x: number, z: number): Stick =>
  (_t, a) => {
    const d = Math.hypot(x - a.pos.x, z - a.pos.z) || 1;
    return { x: (x - a.pos.x) / d, z: (z - a.pos.z) / d };
  };

/** an outside's high ball over (-4.05, 0.9) at the top of the jump, 2.2 s from now */
function highBall(a: Athlete): AttackTarget {
  const { contact, tc } = contactAt(a, -4.05, 2.2);
  return { kind: 'point', contact, tc, key: 'ball 1' };
}

describe('the approach assist moves the body along the perfect run, never the ball', () => {
  it('at 0 the run is all yours: the command is untouched', () => {
    const a = hitter();
    const cmd = { moveX: 0.3, moveZ: -0.4, sprint: true };
    expect(new ApproachAssist().frame(a, cmd, highBall(a), 0, 0, NO_BALL)).toBe(false);
    expect(cmd).toEqual({ moveX: 0.3, moveZ: -0.4, sprint: true });
  });

  it('at full strength a hitter who touches nothing is run to the take-off spot on time', () => {
    const a = hitter();
    const from = a.pos.clone();
    const r = runWith(a, highBall(a), 1, 2);
    const p = r.plan!;
    expect(r.steered).toBe(true);
    const plant = plantOf(a, p, from);
    const feet = r.feetAt(p.tPress);
    expect(Math.hypot(feet.x - plant.x, feet.z - plant.z)).toBeLessThan(0.15);
    // the run starts when a perfect one does
    expect(Math.abs(r.firstMove - p.tStart)).toBeLessThan(0.05);
  });

  it('at 0.3 a hitter who touches nothing moves at about 0.3 of the run', () => {
    const a = hitter();
    const r = runWith(a, highBall(a), 0.3, 2);
    expect(r.topSpeed).toBeGreaterThan(0.5);
    expect(r.topSpeed).toBeLessThan(0.4 * a.stats.approachSpeed);
  });

  it('one who runs early is held back', () => {
    const go = (s: number) => {
      const a = hitter();
      const spot = highBall(a) as { contact: THREE.Vector3 };
      const r = runWith(a, highBall(a), s, 2, towards(spot.contact.x, spot.contact.z));
      return r;
    };
    const free = go(0);
    const held = go(0.6);
    const tStart = held.plan!.tStart;
    const moved = (r: ReturnType<typeof go>) => Math.hypot(r.feetAt(tStart).x + 4.85, r.feetAt(tStart).z - 3.7);
    expect(moved(held)).toBeLessThan(moved(free) * 0.7);
  });

  it('one who is late is pushed on', () => {
    const go = (s: number) => {
      const a = hitter();
      const plan = runWith(hitter(), highBall(a), 1, 0.05).plan!;
      const late = plan.tStart + 0.2;
      const spot = plantOf(a, plan, a.pos.clone());
      const r = runWith(a, highBall(a), s, 2, (t, b) => (t < late ? { x: 0, z: 0 } : towards(spot.x, spot.z)(t, b)));
      const feet = r.feetAt(plan.tPress);
      return Math.hypot(feet.x - spot.x, feet.z - spot.z);
    };
    expect(go(0.6)).toBeLessThan(go(0) - 0.2);
  });

  it('a left-handed hitter is run to the take-off spot on their side', () => {
    const right = runWith(hitter(), highBall(hitter()), 1, 2);
    const lefty = hitter(-4.85, 3.7, -1);
    const from = lefty.pos.clone();
    const left = runWith(lefty, highBall(lefty), 1, 2);
    const p = left.plan!;
    const plant = plantOf(lefty, p, from);
    const feet = left.feetAt(p.tPress);
    expect(Math.hypot(feet.x - plant.x, feet.z - plant.z)).toBeLessThan(0.15);
    // the ball is met in front of the hitting shoulder: a lefty's feet are on the other side of it
    expect(Math.sign(right.plan!.feet.x - -4.05)).toBe(-Math.sign(p.feet.x - -4.05));
  });

  it('a hand changed in Settings in the middle of the run plans the run again, to the take-off spot for the new hand', () => {
    const a = hitter();
    const target = highBall(a) as Extract<AttackTarget, { kind: 'point' }>;
    const assist = new ApproachAssist();
    const cue = new RunCue();
    assist.frame(a, { moveX: 0, moveZ: 0, sprint: false }, target, 1, 0, NO_BALL);
    cue.update(a, target, 0, NO_BALL);
    const right = assist.plan!.feet.x - target.contact.x;
    const ringsRight = cue.plan!.feet.x - target.contact.x;
    a.hand = -1;
    assist.frame(a, { moveX: 0, moveZ: 0, sprint: false }, target, 1, 1 / 60, NO_BALL);
    cue.update(a, target, 1 / 60, NO_BALL);
    expect(Math.sign(assist.plan!.feet.x - target.contact.x)).toBe(-Math.sign(right));
    expect(Math.sign(cue.plan!.feet.x - target.contact.x)).toBe(-Math.sign(ringsRight));
  });

  it("off the net, the hitter drifts back to the run's start and stops there", () => {
    const a = hitter(-4.05, 0.7);
    const start: AttackTarget = { kind: 'start', x: -4.85, z: 3.7, key: 'pass' };
    let overshoot = 0;
    const r = runWith(a, start, 1, 3, (_t, b) => {
      overshoot = Math.max(overshoot, b.pos.z - 3.7);
      return { x: 0, z: 0 };
    });
    expect(Math.hypot(r.a.pos.x + 4.85, r.a.pos.z - 3.7)).toBeLessThan(ASSIST.approach.stop + 0.05);
    expect(overshoot).toBeLessThan(0.1);
  });

  it('at a low strength your stick wins: push the other way and you go the other way', () => {
    const a = hitter(-4.05, 0.7);
    const start: AttackTarget = { kind: 'start', x: -4.85, z: 3.7, key: 'pass' };
    const r = runWith(a, start, 0.2, 1, () => ({ x: 1, z: 0 }));
    expect(r.a.pos.x).toBeGreaterThan(-4.05 + 1);
  });

  it('a ball the hitter cannot get to is let go', () => {
    const a = hitter();
    const far: AttackTarget = { kind: 'point', contact: new THREE.Vector3(10, 3, 0.9), tc: 0.5, key: 'far' };
    const cmd = { moveX: 0.2, moveZ: 0, sprint: false };
    expect(new ApproachAssist().frame(a, cmd, far, 1, 0, NO_BALL)).toBe(false);
    expect(cmd).toEqual({ moveX: 0.2, moveZ: 0, sprint: false });
  });

  it('a hitter already on the run keeps running when the set comes sooner than they can meet it at the top of a full jump', () => {
    const a = hitter();
    const assist = new ApproachAssist();
    const dash = contactAt(a, -2.1, 1.3);
    const expected: AttackTarget = { kind: 'point', ...dash, key: 'pass' };
    // (the setter gives it 0.3 s sooner than the run was timed for: the full run now misses it)
    const sooner: AttackTarget = { kind: 'point', contact: dash.contact, tc: dash.tc - 0.3, key: 'set' };
    const setAt = 0.3;
    let speedAtSet = 0;
    let slowest = Infinity;
    let t = 0;
    for (let i = 0; !assist.plan || t < assist.plan.tPress; i++) {
      const up = t >= setAt - 1e-9;
      if (up && !speedAtSet) {
        speedAtSet = a.speed;
        expect(planToPoint(a, t, dash.contact, sooner.tc, 0, 0, undefined, 0, 'bend')!.error).toBeGreaterThan(ASSIST.approach.miss);
      }
      if (i % 2 === 0) {
        a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
        expect(assist.frame(a, a.cmd, up ? sooner : expected, 1, t, NO_BALL)).toBe(true);
      }
      t += DT;
      a.step(DT, t);
      if (up) slowest = Math.min(slowest, a.speed);
    }
    expect(speedAtSet).toBeGreaterThan(1);
    expect(slowest).toBeGreaterThan(speedAtSet * 0.9);
  });

  it('a hitter late for a quick set to the inside runs on at the ball until they jump, never stopping at the plant', () => {
    const a = hitter();
    const assist = new ApproachAssist();
    const dash = contactAt(a, -2.1, 1.3);
    const expected: AttackTarget = { kind: 'point', ...dash, key: 'pass' };
    // the set: low and quick from the setter to where the run was going, 0.3 s sooner than it was timed for
    const setAt = 0.3;
    const { env } = headlessGame('spike', 'OH').sim;
    const ball = makeBall();
    ball.p = { x: 0.5, y: 2.3, z: 0.9 };
    solveFixedTime(ball.p, dash.contact, dash.tc - 0.3 - setAt, { x: 0, y: 0, z: 0 }, ball.v);
    const pred = new BallPredictor(DT, 3);
    pred.compute(ball, env, setAt);
    let slowest = Infinity;
    let past = 0;
    let t = 0;
    // (up to a jump 0.2 s late)
    for (let i = 0; past < 0.2; i++) {
      const up = t >= setAt - 1e-9;
      if (i % 2 === 0) {
        a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
        assist.frame(a, a.cmd, up ? { kind: 'ball', key: 'set' } : expected, 1, t, () => pred);
      }
      t += DT;
      a.step(DT, t);
      if (up && t > assist.plan!.tPress) {
        past += DT;
        slowest = Math.min(slowest, a.speed);
      }
    }
    expect(assist.plan!.error).toBeGreaterThan(ASSIST.approach.miss);
    expect(slowest).toBeGreaterThan(a.stats.approachSpeed * 0.75);
  });

  it('a hitter on the run to a set too low for a full jump is run on, not left standing', () => {
    const a = hitter();
    const assist = new ApproachAssist();
    const target = contactAt(a, -2.1, 1.3);
    // the set never gets as high as the hand at the top of their jump
    const { env } = headlessGame('spike', 'OH').sim;
    const ball = makeBall();
    ball.p = { x: 0.5, y: 2, z: 0.9 };
    solveApex(ball.p, { x: -2.1, y: 2.2, z: 0.9 }, 2.6, { x: 0, y: 0, z: 0 }, ball.v);
    const pred = new BallPredictor(DT, 3);
    pred.compute(ball, env, 0.3);
    let t = 0;
    for (let i = 0; t < 0.6; i++) {
      const up = t >= 0.3 - 1e-9;
      if (i % 2 === 0) {
        a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
        const steered = assist.frame(
          a,
          a.cmd,
          up ? { kind: 'ball', key: 'set' } : { kind: 'point', ...target, key: 'pass' },
          1,
          t,
          () => pred,
        );
        expect(steered).toBe(true);
      }
      t += DT;
      a.step(DT, t);
    }
    expect(a.speed).toBeGreaterThan(a.stats.approachSpeed * 0.75);
  });

  it('a hitter waiting at their start for their run is not run at a set they cannot reach', () => {
    const a = hitter();
    const assist = new ApproachAssist();
    const cmd = { moveX: 0, moveZ: 0, sprint: false };
    assist.frame(a, cmd, { kind: 'point', ...contactAt(a, -2.1, 3), key: 'pass' }, 1, 0, NO_BALL);
    // (their run is planned, but not yet begun)
    expect(assist.plan!.tStart).toBeGreaterThan(0.5);
    const waiting = { moveX: 0, moveZ: 0, sprint: false };
    expect(assist.frame(a, waiting, { kind: 'point', ...contactAt(a, 6, 0.8), key: 'set' }, 1, 0.1, NO_BALL)).toBe(false);
    expect(waiting).toEqual({ moveX: 0, moveZ: 0, sprint: false });
  });

  it('a pass already played is no reason to stand still: the assist runs you on', () => {
    const a = hitter();
    a.startAction('pass', 0).resolved = true;
    const cmd = { moveX: 0, moveZ: 0, sprint: false };
    expect(new ApproachAssist().frame(a, cmd, highBall(a), 1, 0, NO_BALL)).toBe(true);
  });

  it('a pass still to be played is yours: the assist waits', () => {
    const a = hitter();
    a.startAction('pass', 0);
    const cmd = { moveX: 0, moveZ: 0, sprint: false };
    expect(new ApproachAssist().frame(a, cmd, highBall(a), 1, 0, NO_BALL)).toBe(false);
  });

  it('at full strength, past the moment to jump, the run goes on at full pace to the net: it never stops short at the plant', () => {
    const a = hitter();
    const from = a.pos.clone();
    const r = runWith(a, highBall(a), 1, 4);
    const p = r.plan!;
    const plant = plantOf(a, p, from);
    // a little after the moment to jump it is still going, closer to the net than the plant
    const late = r.feetAt(p.tPress + 0.15);
    expect(Math.abs(late.z)).toBeLessThan(Math.abs(plant.z) - 0.3);
    // and it stops at the net, never into it
    expect(Math.abs(r.a.pos.z)).toBeLessThan(FEET_OFF_NET + ASSIST.approach.netStop + 0.05);
    expect(Math.abs(r.a.pos.z)).toBeGreaterThanOrEqual(FEET_OFF_NET - 1e-6);
  });

  it('the plant is yours: once loading, the assist lets go', () => {
    const a = hitter();
    a.jumpPress();
    a.step(DT, DT);
    expect(a.state).toBe('load');
    const cmd = { moveX: 0, moveZ: 0, sprint: false };
    expect(new ApproachAssist().frame(a, cmd, highBall(a), 1, DT, NO_BALL)).toBe(false);
  });
});

// ---------------------------------------------------------------- in the game

/**
 * A Spike Drill rep played with the approach assist at `s`: the player's hands only jump, at the
 * moment the run being followed plants, and hold the load as long as it does. Returns how far
 * the ball is from the hitting hand's ideal point at the top of the jump (Infinity: no jump), and
 * how far the feet went from the start.
 */
function assistedRep(pos: 'OH' | 'MB', s: number, helped = true, late = 0) {
  const game = headlessGame('spike', pos);
  // (the drill sees only its own settings; the seat reads this one)
  (game.host.settings as Settings).approachAssist = s;
  const me = game.seat.athlete;
  const start = me.pos.clone();
  let moved = 0;
  let pressAt = -1;
  let releaseAt = -1;
  let atTop = Infinity;
  let closest = Infinity;
  let rising = false;
  const ideal = new THREE.Vector3();
  for (let f = 0; f < 12 * 60; f++) {
    const hands = { ...idleIntent(), yaw: game.seat.intent.yaw, helped };
    const p = game.seat.approach.plan;
    if (p && pressAt < 0 && me.state === 'ground' && game.sim.simTime >= p.tPress + late - 1 / 120) {
      pressAt = game.sim.simTime;
      releaseAt = pressAt + p.hold;
      hands.pressed = ['jump'];
      hands.held = ['jump'];
    } else if (pressAt >= 0 && releaseAt > 0 && game.sim.simTime < releaseAt) hands.held = ['jump'];
    else if (releaseAt > 0) {
      hands.released = ['jump'];
      releaseAt = 0;
    }
    game.frame(hands);
    moved = Math.max(moved, Math.hypot(me.pos.x - start.x, me.pos.z - start.z));
    if (me.state === 'air') {
      // the closest the ball comes to the hand in the air: where a swing on time meets it
      me.idealContact(ideal);
      const bb = game.sim.ball.pos;
      closest = Math.min(closest, Math.hypot(bb.x - ideal.x, bb.y - ideal.y, bb.z - ideal.z));
      if (me.vel.y > 0) rising = true;
      else if (rising) {
        me.idealContact(ideal);
        const b = game.sim.ball.pos;
        atTop = Math.hypot(b.x - ideal.x, b.y - ideal.y, b.z - ideal.z);
        break;
      }
    }
    if (game.sim.ball.state.rest) break;
  }
  return { atTop, moved, closest };
}

describe('the approach assist in the Spike Drill', () => {
  it('with full approach assist a hitter who only jumps meets a high ball to the outside at the top of the jump', () => {
    expect(assistedRep('OH', 1).atTop).toBeLessThan(CONTACT.spikeReach);
  });
  it('with full approach assist the middle who only jumps meets the quick', () => {
    expect(assistedRep('MB', 1).atTop).toBeLessThan(CONTACT.spikeReach);
  });
  it('with full approach assist a hitter who jumps a little late is carried on under the ball: it still comes well within reach', () => {
    // the run goes on past the plant at full pace, so a jump 0.1 s late is still a running jump
    // (stopped at the plant it was a standing one, and the ball came 0.34 m from the hand)
    expect(assistedRep('OH', 1, true, 0.1).closest).toBeLessThan(CONTACT.spikeReach * 0.8);
  });
  it('at 0 a hitter who touches nothing stays at the start', () => {
    expect(assistedRep('OH', 0).moved).toBeLessThan(0.05);
  });
  it('an autopilot is never helped', () => {
    expect(assistedRep('OH', 1, false).moved).toBeLessThan(0.05);
  });
  it('the approach assist is a number from 0 to 1, off for a new player', () => {
    expect(DEFAULT_SETTINGS.approachAssist).toBe(0);
    expect(sanitizeSettings({ approachAssist: 2 }).approachAssist).toBe(1);
    expect(sanitizeSettings({ approachAssist: 'x' }).approachAssist).toBe(0);
  });
});

// ---------------------------------------------------------------- the Mini Rally

describe('the approach assist in the Mini Rally: off the net on every pass, and any set to you', () => {
  const facts = {
    frontRowHitter: true,
    backRowHitter: false,
    playingIt: false,
    ourSide: true,
    touches: 1,
    overpass: false,
    byMe: false,
    setForMe: false,
    setForThisTouch: false,
    live: true,
    defending: false,
    receiving: false,
  };
  it("as a ball we must defend is played (their attack, their free ball), a front-row hitter who isn't taking it goes to their run's start: before our pass, not after it", () => {
    const theirs = { ...facts, ourSide: false, touches: 0, defending: true };
    expect(rallyAttackPhase(theirs)).toBe('start');
    // the one sent to dig it digs it; a back-row player has no run; their set still to come, the block comes first
    expect(rallyAttackPhase({ ...theirs, receiving: true })).toBe(null);
    expect(rallyAttackPhase({ ...theirs, frontRowHitter: false })).toBe(null);
    expect(rallyAttackPhase({ ...theirs, defending: false })).toBe(null);
    // a ball off our own block, coming down on our side, is defended the same way
    expect(rallyAttackPhase({ ...facts, touches: 0, defending: true })).toBe('start');
  });
  it('a back-row hitter (a match: the pipe, the D) defends a ball to defend, and goes to their run’s start on our pass', () => {
    const back = { ...facts, frontRowHitter: false, backRowHitter: true };
    // their attack, their free ball, a ball off a block: the back row digs it, nobody leaves their place for a run
    expect(rallyAttackPhase({ ...back, ourSide: false, touches: 0, defending: true })).toBe(null);
    expect(rallyAttackPhase({ ...back, touches: 0, defending: true })).toBe(null);
    // our pass is up: to where the run starts, behind the 3 m line (also after passing it themselves)
    expect(rallyAttackPhase(back)).toBe('start');
    expect(rallyAttackPhase({ ...back, byMe: true })).toBe('start');
    expect(rallyAttackPhase({ ...back, playingIt: true })).toBe(null);
    expect(rallyAttackPhase({ ...back, overpass: true })).toBe(null);
    expect(rallyAttackPhase({ ...back, touches: 2, setForMe: true, setForThisTouch: true })).toBe('set');
  });
  it('between points nothing is run: a touch from the point before is never a ball to run', () => {
    expect(rallyAttackPhase({ ...facts, live: false })).toBe(null);
    expect(rallyAttackPhase({ ...facts, ourSide: false, touches: 0, defending: true, live: false })).toBe(null);
  });
  it("when our pass goes up, a front-row hitter who isn't playing it goes to their run's start", () => {
    expect(rallyAttackPhase(facts)).toBe('start');
  });
  it('the passer is not sent anywhere while they play it', () => {
    expect(rallyAttackPhase({ ...facts, playingIt: true })).toBe(null);
  });
  it("a hitter who passed or dug the first ball goes to their run's start like the rest", () => {
    expect(rallyAttackPhase({ ...facts, byMe: true })).toBe('start');
    expect(rallyAttackPhase({ ...facts, byMe: true, frontRowHitter: false })).toBe(null);
  });
  it("a libero's second ball to you is a set to run", () => {
    expect(rallyAttackPhase({ ...facts, touches: 2, setForMe: true, setForThisTouch: true })).toBe('set');
  });
  it('a set for you from an earlier rally is not this one', () => {
    expect(rallyAttackPhase({ ...facts, touches: 2, setForMe: true, setForThisTouch: false })).toBe(null);
  });
  it('your own second ball is not a set to you', () => {
    expect(rallyAttackPhase({ ...facts, touches: 2, byMe: true, setForMe: true, setForThisTouch: true })).toBe(null);
  });
  it('a ball on their side, or a set to someone else, is nothing to run', () => {
    expect(rallyAttackPhase({ ...facts, ourSide: false })).toBe(null);
    expect(rallyAttackPhase({ ...facts, touches: 2, setForThisTouch: true })).toBe(null);
  });

  it('the setter writes down which touch their set was for', () => {
    const game = headlessGame('rally', 'OH');
    (game.host.settings as Settings).approachAssist = 1;
    const home = (game.mode as MiniRally).home;
    let checked = false;
    for (let f = 0; f < 40 * 60 && !checked; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (lt?.kind === 'set' && lt.side === 1 && !lt.athlete?.isUser && home.touches === 2) {
        expect(home.setForTouch).toBe(lt);
        checked = true;
      }
    }
    expect(checked).toBe(true);
  });

  it('an outside put at the net as our pass goes up is taken back off it towards their run', () => {
    const game = headlessGame('rally', 'OH');
    (game.host.settings as Settings).approachAssist = 1;
    const home = (game.mode as MiniRally).home;
    const me = game.seat.athlete;
    const lane = laneFor('OH', 1);
    let before = -1;
    let after = -1;
    for (let f = 0; f < 60 * 60 && after < 0; f++) {
      const lt = game.sim.ball.lastTouch;
      const pass = lt?.side === 1 && home.touches === 1 && lt.athlete !== me && lt.kind !== 'serve';
      if (pass && before < 0 && me.state === 'ground') {
        game.seat.place(lane.x, 0.8, 0);
        before = Math.hypot(me.pos.x - lane.sx, me.pos.z - lane.sz);
      }
      game.frame();
      if (before >= 0 && home.touches !== 1) after = Math.hypot(me.pos.x - lane.sx, me.pos.z - lane.sz);
    }
    expect(before).toBeGreaterThan(2);
    expect(after).toBeLessThan(before - 1.5);
  });

  it("an outside at the net (a block) as their attack is hit gets back to their run's start before our set: a go is a full run", () => {
    // before, the move off the net waited for our pass, and the go was planned from wherever they
    // stood: 3.2 m off the start at the pass. Now it starts at the hit (the ball is known to come
    // over). (A go is run before the set: what counts is that the run started from the start.)
    const closest: number[] = [];
    // (our side digs their attack and sets it about once in 150 s: rallies until it has five times)
    for (let seed = 1; closest.length < 5 && seed <= 30; seed++) {
      const game = headlessGame('rally', 'OH', seed);
      (game.host.settings as Settings).approachAssist = 1;
      const mode = game.mode as MiniRally;
      const home = mode.home;
      const me = game.seat.athlete;
      home.userPlay = SET_PLAYS.OH![2]!;
      const lane = laneFor('OH', 1);
      const seen = new Set<unknown>();
      let placed = false;
      let near = Infinity;
      for (let f = 0; f < 150 * 60; f++) {
        const lt = game.sim.ball.lastTouch;
        const live = (mode as unknown as { phase: string }).phase === 'live';
        if (!live) placed = false;
        const hit = lt && lt.side === -1 && (lt.kind === 'spike' || lt.kind === 'tip') && !seen.has(lt);
        if (live && hit && home.situation === 'theirHit' && me.state === 'ground' && home.receiver !== me) {
          seen.add(lt);
          game.seat.place(lane.x, 0.6, 0);
          placed = true;
          near = Infinity;
        }
        game.frame();
        const l2 = game.sim.ball.lastTouch;
        if (placed) near = Math.min(near, Math.hypot(me.pos.x - lane.sx, me.pos.z - lane.sz));
        if (placed && l2?.side === 1 && l2.kind === 'set' && home.touches === 2) {
          closest.push(near);
          placed = false;
        }
      }
    }
    expect(closest.length).toBeGreaterThanOrEqual(4);
    expect(closest.filter((d) => d <= ASSIST.approach.transitionNear).length).toBeGreaterThanOrEqual(closest.length - 1);
  }, 180_000);

  it("a new call before the setter has called the pass is a new run: it is planned and timed again, not the old call's", () => {
    const game = headlessGame('rally', 'OH', 1);
    (game.host.settings as Settings).approachAssist = 1;
    const mode = game.mode as MiniRally;
    const home = mode.home;
    mode.selectCall(1);
    let checked = 0;
    for (let f = 0; f < 60 * 60 && checked < 3; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      const before = mode.userAttack();
      if (!before || lt?.side !== 1 || home.touches !== 1 || home.callLocked) continue;
      // the same call is the same run; another call is a new one
      expect(mode.userAttack()!.key).toBe(before.key);
      mode.selectCall(2);
      const after = mode.userAttack()!;
      expect(after.key).not.toBe(before.key);
      mode.selectCall(1);
      expect(mode.userAttack()!.key).not.toBe(after.key);
      checked++;
      for (let k = 0; k < 120 && game.sim.ball.lastTouch === lt; k++) game.frame();
    }
    expect(checked).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('off a semi-system pass the run is to the set you get, not the one you called: an outside who called the 3 is run to the go at the pin', () => {
    const game = headlessGame('rally', 'OH', 1);
    (game.host.settings as Settings).approachAssist = 1;
    const mode = game.mode as MiniRally;
    const home = mode.home;
    const me = game.seat.athlete;
    const plays = SET_PLAYS.OH!;
    mode.selectCall(plays.findIndex((p) => p.short === '3'));
    const go = plays.find((p) => p.short === 'Go')!;
    let sent: unknown = null;
    let checked = 0;
    for (let f = 0; f < 90 * 60 && !checked; f++) {
      game.frame();
      const ball = game.sim.ball;
      const lt = ball.lastTouch;
      if (lt?.side !== 1 || lt.kind === 'serve' || home.touches !== 1 || lt.athlete === me) continue;
      if (sent !== lt) {
        // the pass goes 2.4 m off the net
        sent = lt;
        const v = { x: 0, y: 0, z: 0 };
        solveApex({ ...ball.state.p }, { x: 1, y: 2.3, z: 2.4 }, 4.6, { x: 0, y: 0, z: 0 }, v);
        ball.hit(v, { x: 0, y: 0, z: 0 }, 0, game.sim.simTime);
        // (you at your run's start, so the run is planned)
        game.seat.place(go.lane.sx, go.lane.sz, 0);
        continue;
      }
      if (home.read?.touch !== lt || home.read.call !== 'semi') continue;
      const at = mode.userAttack();
      if (at?.kind !== 'point') continue;
      expect(at.contact.x).toBeCloseTo(go.lane.x, 6);
      checked++;
    }
    expect(checked).toBe(1);
  }, 60_000);

  it('between points and through the serve, the assist runs nobody: the receive and base spots are yours', () => {
    // (before, a ball of theirs left on our side from the point before held an outside at their run's
    // start through the next serve, ours or theirs)
    let between = 0;
    let steered = 0;
    let points = 0;
    for (const pos of ['OH', 'OPP', 'MB'] as const) {
      const game = headlessGame('rally', pos, 5);
      (game.host.settings as Settings).approachAssist = 1;
      const mode = game.mode as MiniRally;
      const phaseOf = () => (mode as unknown as { phase: string }).phase;
      let was = phaseOf();
      for (let f = 0; f < 120 * 60; f++) {
        game.frame();
        const ph = phaseOf();
        if (ph !== was && ph === 'prepare') points++;
        was = ph;
        if (ph === 'live') continue;
        between++;
        if (mode.userAttack()) steered++;
      }
    }
    expect(points).toBeGreaterThanOrEqual(6);
    expect(between).toBeGreaterThan(1000);
    expect(steered).toBe(0);
  }, 60_000);

  it('an overpass is nothing to run: the hitter is left free at the net for it', () => {
    expect(rallyAttackPhase({ ...facts, overpass: true })).toBe(null);
    expect(rallyAttackPhase({ ...facts, byMe: true, overpass: true })).toBe(null);
  });

  it("an outside at the net as our pass goes over is not pulled back to their run's start", () => {
    const game = headlessGame('rally', 'OH', 20);
    (game.host.settings as Settings).approachAssist = 1;
    const mode = game.mode as MiniRally;
    const home = mode.home;
    const me = game.seat.athlete;
    const { ball } = game.sim;
    const lane = laneFor('OH', 1);
    let at: { x: number; z: number } | null = null;
    for (let f = 0; f < 60 * 60 && !at; f++) {
      game.frame();
      const lt = ball.lastTouch;
      if (lt?.side !== 1 || home.touches !== 1 || lt.kind === 'serve') continue;
      // (our first pass goes over the net: sent there by hand, as too few do to wait for one)
      ball.launch({ x: ball.pos.x, y: ball.pos.y, z: ball.pos.z }, { x: 0, y: 9, z: -ball.pos.z / 0.9 });
      // (the same first touch, read again: the team keeps its answer for a touch in `overFor`)
      ball.lastTouch = lt;
      (home as unknown as { overFor: unknown }).overFor = null;
      expect(home.overpass(game.sim)).toBe(true);
      game.seat.place(lane.x, 0.8, 0);
      at = { x: me.pos.x, z: me.pos.z };
    }
    expect(at).not.toBeNull();
    let runs = 0;
    for (let f = 0; f < 40; f++) {
      game.frame();
      expect(home.touches).toBe(1);
      if (mode.userAttack()) runs++;
    }
    expect(runs).toBe(0);
    expect(Math.hypot(me.pos.x - at!.x, me.pos.z - at!.z)).toBeLessThan(0.2);
  });
});

/**
 * A Mini Rally where the player passes the first serve that comes their way (put under it, pass
 * pressed on time), then has only hands that jump at the followed run's plant. Returns how far the
 * ball is from the hitting hand at the top of that jump (Infinity: none), and whether a set came.
 */
function passThenHit(pos: 'OH' | 'OPP', seed: number) {
  const game = headlessGame('rally', pos, seed);
  (game.host.settings as Settings).approachAssist = 1;
  const home = (game.mode as MiniRally).home;
  const me = game.seat.athlete;
  const ideal = new THREE.Vector3();
  const b = { x: 0, y: 0, z: 0 };
  let passAt = -1;
  let passed = false;
  let set = false;
  let cued = false;
  let pressAt = -1;
  let releaseAt = -1;
  let rising = false;
  for (let f = 0; f < 30 * 60; f++) {
    const now = game.sim.simTime;
    const lt = game.sim.ball.lastTouch;
    const hands = { ...idleIntent(), yaw: 0 };
    if (passAt < 0 && !passed && lt?.kind === 'serve' && lt.side === -1 && game.sim.ball.active) {
      const pred = game.sim.ball.ensurePrediction(game.sim.env);
      const t = pred.descendThrough(me.height * 0.34 + 0.05, now);
      if (t > 0 && pred.posAt(t, b) && b.z > 0.5) {
        game.seat.place(b.x, b.z + 0.45, 0);
        passAt = t - TIMING.passLead;
      }
    }
    if (passAt > 0 && now >= passAt) {
      hands.pressed = ['pass'];
      passAt = 0;
    }
    if (lt?.athlete === me && lt.kind === 'pass') passed = true;
    if (passed && lt?.kind === 'set' && lt.side === 1 && home.setFor === me) set = true;
    if (set && me.state === 'ground' && (game.mode as MiniRally).runCue.plan) cued = true;
    const p = game.seat.approach.plan;
    if (set && p && pressAt < 0 && me.state === 'ground' && now >= p.tPress - 1 / 120) {
      pressAt = now;
      releaseAt = now + p.hold;
      hands.pressed = ['jump'];
      hands.held = ['jump'];
    } else if (pressAt >= 0 && releaseAt > 0 && now < releaseAt) hands.held = ['jump'];
    else if (releaseAt > 0) {
      hands.released = ['jump'];
      releaseAt = 0;
    }
    game.frame(hands);
    if (me.state === 'air' && pressAt >= 0) {
      if (me.vel.y > 0) rising = true;
      else if (rising) {
        me.idealContact(ideal);
        const bp = game.sim.ball.pos;
        return { set, cued, atTop: Math.hypot(bp.x - ideal.x, bp.y - ideal.y, bp.z - ideal.z) };
      }
    }
    if (passed && (lt?.side === -1 || game.sim.ball.state.rest)) break;
  }
  return { set, cued, atTop: Infinity };
}

/**
 * The first of a few rallies (seeds from 3000) whose first serve comes to you and whose set comes back
 * to you after your pass. (Which rallies do moves with any change to the serve, the pass or the set,
 * so the test looks for one instead of naming a seed.)
 */
function passedAndSet() {
  for (let seed = 3000; !passed?.set && seed < 3020; seed++) passed = passThenHit('OH', seed);
  return passed!;
}
/** (played once, for both tests that ask) */
let passed: ReturnType<typeof passThenHit> | undefined;

/** a Mini Rally hitter on `call` at full assist who only jumps, `late` s after the plan says: how close each set comes to the hand */
function lateRallyJumps(pos: 'OH' | 'MB' | 'OPP', call: number, seed: number, late: number): number[] {
  const game = headlessGame('rally', pos, seed);
  (game.host.settings as Settings).approachAssist = 1;
  const home = (game.mode as MiniRally).home;
  const me = game.seat.athlete;
  const ap = game.seat.approach;
  const ideal = new THREE.Vector3();
  const out: number[] = [];
  let setKey: unknown = null;
  // (each set measured once: a dropped set can lie at rest, still the last touch, while the dead ball lasts)
  let measured: unknown = null;
  let pressAt = -1,
    releaseAt = -1,
    closest = Infinity,
    lastPlanPress = -1;
  for (let f = 0; f < 60 * 60; f++) {
    home.userPlay = SET_PLAYS[pos]![call]!;
    const now = game.sim.simTime;
    const lt = game.sim.ball.lastTouch;
    const hands = { ...idleIntent(), yaw: game.seat.intent.yaw };
    if (lt?.kind === 'set' && lt.side === 1 && home.setFor === me && lt !== setKey && lt !== measured && !lt.athlete?.isUser) {
      setKey = lt;
      pressAt = -1;
      releaseAt = -1;
      closest = Infinity;
      lastPlanPress = -1;
    }
    const p = ap.plan;
    if (p) lastPlanPress = p.tPress;
    if (setKey && pressAt < 0 && me.state === 'ground' && lastPlanPress > 0 && now >= lastPlanPress + late - 1 / 120) {
      pressAt = now;
      releaseAt = now + (p?.hold ?? 0.3);
      hands.pressed = ['jump'];
      hands.held = ['jump'];
    } else if (pressAt >= 0 && releaseAt > 0 && now < releaseAt) hands.held = ['jump'];
    else if (releaseAt > 0) {
      hands.released = ['jump'];
      releaseAt = 0;
    }
    game.frame(hands);
    if (setKey && me.state === 'air') {
      me.idealContact(ideal);
      const b = game.sim.ball.pos;
      closest = Math.min(closest, Math.hypot(b.x - ideal.x, b.y - ideal.y, b.z - ideal.z));
    }
    if (setKey && (game.sim.ball.lastTouch !== setKey || game.sim.ball.state.rest)) {
      if (pressAt >= 0) out.push(closest);
      measured = setKey;
      setKey = null;
    }
  }
  return out;
}

describe('an inside ball is run before the set', () => {
  it('once an outside is at their start for an inside 3 ball, the run is on: it never sends them back to the start', () => {
    // (MatusGib, 2026-12-11: "when running inside balls ... you stop running too early"; 0.9 m into
    // the run the assist took them back to their start)
    let runs = 0;
    for (const seed of [1, 2, 3]) {
      const game = headlessGame('rally', 'OH', seed);
      (game.host.settings as Settings).approachAssist = 1;
      const mode = game.mode as MiniRally;
      const home = mode.home;
      const me = game.seat.athlete;
      home.userPlay = SET_PLAYS.OH![3]!;
      let pass: unknown = null;
      let running = false;
      for (let f = 0; f < 60 * 60; f++) {
        game.frame();
        const lt = game.sim.ball.lastTouch;
        if (lt?.side === 1 && home.touches === 1 && lt.athlete !== me && lt !== pass) {
          pass = lt;
          running = false;
        }
        if (!pass || lt !== pass) continue;
        const k = mode.userAttack()?.kind;
        if (k === 'point') {
          if (!running) runs++;
          running = true;
        }
        if (running) expect(k).not.toBe('start');
      }
    }
    expect(runs).toBeGreaterThanOrEqual(3);
  }, 60_000);
});

describe('a call made in the middle of a Spike Drill rep', () => {
  it('a call made after the toss is the next set: this rep is set the call it was tossed for, the next rep the new one', () => {
    const game = headlessGame('spike', 'OH');
    const drill = game.mode as SpikeDrill;
    const xs: number[] = [];
    let called = false;
    let setFor: unknown = null;
    for (let f = 0; f < 40 * 60 && xs.length < 2; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (!called && lt?.kind === 'feed') {
        drill.selectCall(3);
        called = true;
      }
      if (lt?.kind === 'set' && lt !== setFor) {
        setFor = lt;
        const pred = game.sim.ball.ensurePrediction(game.sim.env);
        const p = { x: 0, y: 0, z: 0 };
        pred.posAt(pred.descendThrough(3, game.sim.simTime), p);
        xs.push(p.x);
      }
    }
    expect(xs.length).toBe(2);
    // the high ball to the pin, then the 3 ball inside
    expect(Math.abs(xs[0]! - laneFor('OH', 1).x)).toBeLessThan(0.6);
    expect(Math.abs(xs[1]! - SET_PLAYS.OH![3]!.lane.x)).toBeLessThan(0.6);
  }, 60_000);
});

describe('the approach assist past the moment to jump', () => {
  it('an outside who jumps late for an inside 3 ball is run on under the set, not away from it: it still comes well within reach', () => {
    // (the run used to keep its own way past the plant, away from an inside set going on along the
    // net: 0.45 m from the hand at 0.1 s late, against 0.26 m for a high ball)
    const all: number[] = [];
    for (const seed of [1, 2, 3, 4]) all.push(...lateRallyJumps('OH', 3, seed, 0.1));
    expect(all.length).toBeGreaterThanOrEqual(4);
    expect(all.reduce((a, b) => a + b, 0) / all.length).toBeLessThan(CONTACT.spikeReach * 0.6);
  }, 120_000);
});

describe('the approach assist after your own first touch', () => {
  it('an outside who passes the serve is run from the pass to the set and meets it at the top of the jump', () => {
    const r = passedAndSet();
    expect(r.set).toBe(true);
    expect(r.atTop).toBeLessThan(CONTACT.spikeReach);
  }, 60_000);
});

describe('the timing rings: when to start your run and when to press jump', () => {
  it('a player who sprints straight at the spot as the run ring closes, and presses jump as the jump ring closes, meets the ball at the top of the jump', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -4.05, 2.2);
    const p = new RunCue().update(a, { kind: 'point', contact, tc, key: 'b' }, 0, NO_BALL)!;
    expect(p).not.toBe(null);
    const ideal = new THREE.Vector3();
    let t = 0;
    let rising = false;
    let top: { t: number; miss: number } | null = null;
    for (let i = 0; i < SIM.hz * 4 && !top; i++) {
      if (i % 2 === 0) {
        // the player's hands: Shift+W at the spot once the run ring has closed, Space on the jump ring
        const dx = p.feet.x - a.pos.x;
        const dz = p.feet.z - a.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        const run = t >= p.tStart - 1e-9;
        a.cmd = { moveX: run ? dx / d : 0, moveZ: run ? dz / d : 0, sprint: run, faceYaw: 0 };
        if (a.state === 'ground' && t >= p.tPress - 1e-9) a.jumpPress();
        if (a.state === 'load' && t >= p.tPress + p.hold - 1e-9) a.jumpRelease();
      }
      t += DT;
      a.step(DT, t);
      if (a.state === 'air') {
        if (a.vel.y > 0) rising = true;
        else if (rising) top = { t, miss: a.idealContact(ideal).distanceTo(contact) };
      }
    }
    expect(top).not.toBe(null);
    expect(top!.miss).toBeLessThan(CONTACT.spikeReach);
    expect(Math.abs(top!.t - tc)).toBeLessThan(0.05);
  });

  it('standing further back before the run, the run ring closes earlier', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -4.05, 2.2);
    const target: AttackTarget = { kind: 'point', contact, tc, key: 'b' };
    const cue = new RunCue();
    const first = cue.update(a, target, 0, NO_BALL)!.tStart;
    a.place(a.pos.x, a.pos.z + 1, 0);
    const later = cue.update(a, target, RUN_RINGS.replan.gap, NO_BALL)!.tStart;
    expect(later).toBeLessThan(first - 0.1);
  });

  it('once the run is under way the rings hold still', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -4.05, 2.2);
    const target: AttackTarget = { kind: 'point', contact, tc, key: 'b' };
    const cue = new RunCue();
    const p = cue.update(a, target, 0, NO_BALL)!;
    a.place(a.pos.x, a.pos.z + 1, 0);
    expect(cue.update(a, target, p.tStart + 0.05, NO_BALL)!.tStart).toBe(p.tStart);
  });

  it('a set that comes after your run has begun is timed again, but never calls the run again', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -4.05, 2.2);
    const cue = new RunCue();
    const p = cue.update(a, { kind: 'point', contact, tc, key: 'pass' }, 0, NO_BALL)!;
    // running for 0.2 s, then the set comes (a new ball to time)
    let t = 0;
    while (t < p.tStart + 0.2) {
      a.cmd = { moveX: t >= p.tStart ? p.dir.x : 0, moveZ: t >= p.tStart ? p.dir.z : 0, sprint: t >= p.tStart, faceYaw: 0 };
      t += DT;
      a.step(DT, t);
    }
    const q = cue.update(a, { kind: 'point', contact, tc, key: 'set' }, t, NO_BALL)!;
    expect(q).not.toBe(null);
    expect(q.tStart).toBeLessThanOrEqual(t);
  });

  it('a ring shows for its last moments, lights its moment, and none once you have left the floor', () => {
    const L = RUN_RINGS.lead;
    expect(runRings(5, 5.5, 5 - L - 0.01, true).run).toBe(null);
    const early = runRings(5, 5.5, 5 - L + 0.25, true);
    expect(early.run).toBeCloseTo(L - 0.25, 9);
    expect(early.jump).toBe(null);
    expect(runRings(5, 5.5, 5, true)).toEqual({ run: 0, jump: 0.5 });
    expect(runRings(5, 5.5, 5 + RUN_RINGS.flash + 0.01, true).run).toBe(null);
    expect(runRings(5, 5.5, 5, false)).toEqual({ run: null, jump: null });
    expect(runRings(-1, -1, 5, true)).toEqual({ run: null, jump: null });
  });

  it('a ring meets its circle once, on the frame its moment comes: that is when RUN or JUMP pops up', () => {
    expect(ringMet(0.01, 0)).toBe(true);
    expect(ringMet(0.01, -0.005)).toBe(true);
    // before it, after it, and a ring that went without meeting it (you left the floor first)
    expect(ringMet(0.02, 0.01)).toBe(false);
    expect(ringMet(0, -0.01)).toBe(false);
    expect(ringMet(-0.01, -0.02)).toBe(false);
    expect(ringMet(0.01, null)).toBe(false);
    expect(ringMet(null, 0)).toBe(false);
  });

  it("wherever you wait, the rings keep the time of a run from your run's start: off it, at the net, or turned to watch the pass", () => {
    const start = { x: -4.85, z: 3.7 };
    const at = hitter(start.x, start.z);
    const { contact, tc } = contactAt(at, -4.05, 2.2);
    const target: AttackTarget = { kind: 'point', contact, tc, key: 'b' };
    const right = new RunCue().update(at, target, 0, NO_BALL, { ...start, away: false })!;
    for (const [x, z, yaw] of [
      [-3, 0.8, 0],
      [-1.5, 7.5, 0],
      [3.5, 6, 0],
      [-3.2, 4.5, -Math.PI / 2],
    ] as const) {
      const a = hitter(x, z);
      a.yaw = yaw;
      const p = new RunCue().update(a, target, 0, NO_BALL, { ...start, away: true })!;
      expect(p, `from ${x}, ${z}`).not.toBe(null);
      expect(Math.abs(p.tStart - right.tStart)).toBeLessThan(0.05);
      expect(Math.abs(p.tPress - right.tPress)).toBeLessThan(0.05);
    }
  });

  it("a ball you can't reach from where you stand still has its rings: the time of the jump is the ball's, not yours", () => {
    const a = hitter(3.5, 7);
    const { contact, tc } = contactAt(a, -4.05, 1.3);
    const p = new RunCue().update(a, { kind: 'point', contact, tc, key: 'b' }, 0, NO_BALL, { x: -4.85, z: 3.7, away: false })!;
    expect(p).not.toBe(null);
    const right = new RunCue().update(hitter(), { kind: 'point', contact, tc, key: 'b' }, 0, NO_BALL)!;
    expect(Math.abs(p.tPress - right.tPress)).toBeLessThan(0.05);
  });

  it('every ball our setter can set has the same hint, wherever you stand, whoever it goes to: both rings before the set, off a good pass and off a HIGH! one', () => {
    for (const pos of ['OH', 'OPP'] as const) {
      const calls = new Set<string>();
      let balls = 0;
      let others = 0;
      // (three rallies of two minutes, and more until a pass is called HIGH!: about one in a hundred is)
      for (let seed = 1; seed <= 3 || (seed <= 10 && !calls.has('out')); seed++) {
        // (idle hands and no assist: you never go to your run's start by yourself)
        const game = headlessGame('rally', pos, seed, { level: 'club' });
        const mode = game.mode as MiniRally;
        const home = mode.home;
        const me = game.seat.athlete;
        let pass: unknown = null;
        let shown = false;
        let call = '';
        for (let f = 0; f < 120 * 60; f++) {
          game.frame();
          const lt = game.sim.ball.lastTouch;
          if (lt?.side === 1 && home.touches === 1 && lt.kind !== 'serve' && lt.athlete !== me) {
            if (lt !== pass) shown = false;
            pass = lt;
            const read = home.read?.touch === lt ? home.read : null;
            call = read && !read.bumps ? read.call : '';
            shown ||= game.rings.run !== null && game.rings.jump !== null;
          } else if (pass && lt?.kind === 'set' && lt.side === 1 && lt.athlete !== me) {
            pass = null;
            if (call === '' || call === 'help') continue;
            expect(shown, `${pos} seed ${seed}, ${game.sim.simTime.toFixed(1)} s, a pass called ${call}`).toBe(true);
            balls++;
            calls.add(call);
            if (home.setFor !== me) others++;
          } else pass = null;
        }
      }
      expect(balls).toBeGreaterThan(10);
      expect(others).toBeGreaterThan(0);
      expect([...calls]).toContain('out');
    }
  }, 60_000);

  it('the Spike Drill keeps its rings when you wander off your spot under the toss', () => {
    const game = headlessGame('spike', 'OH');
    const lane = laneFor('OH', 1);
    let sets = 0;
    let was: unknown = null;
    for (let f = 0; f < 30 * 60 && sets < 2; f++) {
      const lt = game.sim.ball.lastTouch;
      // (across the court as the ball leaves the coach: too far to make this one)
      if (lt?.kind === 'feed' && lt !== was) game.seat.place(-lane.sx, 7.5, 0);
      game.frame();
      if (lt?.kind === 'set' && lt !== was) {
        sets++;
        game.frame();
        expect(game.rings.jump).not.toBe(null);
      }
      was = lt;
    }
    expect(sets).toBe(2);
  });

  it("the Spike Drill times your run off the coach's toss: the run ring is closing on you before the set goes up", () => {
    const game = headlessGame('spike', 'OH');
    const line = (game.mode as unknown as { line: { tGo: number; tPlant: number } }).line;
    // the rings on the last frame before the setter's touch
    let before: { run: number | null } | null = null;
    let sawSet = false;
    for (let f = 0; f < 12 * 60 && !sawSet; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (lt?.kind === 'set') sawSet = true;
      else if (lt?.kind === 'feed') before = runRings(line.tGo, line.tPlant, game.sim.simTime, true);
    }
    expect(sawSet).toBe(true);
    expect(before?.run).not.toBe(null);
  });

  it('as our pass leaves the passer, the run ring is already closing on you for the set your call would get', () => {
    const game = headlessGame('rally', 'OH');
    (game.host.settings as Settings).approachAssist = 1;
    const mode = game.mode as MiniRally;
    const me = game.seat.athlete;
    let checked = false;
    for (let f = 0; f < 60 * 60 && !checked; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      // our pass, on the frame it leaves the passer's arms
      if (lt?.side === 1 && lt.athlete !== me && lt.kind !== 'serve' && mode.home.touches === 1) {
        const p = mode.runCue.plan;
        if (!p) continue;
        expect(runRings(p.tStart, p.tPress, game.sim.simTime, me.state === 'ground').run).not.toBe(null);
        checked = true;
      }
    }
    expect(checked).toBe(true);
  });

  it("a set to someone else: your run still plays out, and its path runs from your run's start", () => {
    const lane = laneFor('OH', 1);
    let checked = false;
    // (our setter has no liking for you: the case comes up in two minutes on nearly any seed)
    for (let seed = 1000; seed < 1005 && !checked; seed++) {
      const game = headlessGame('rally', 'OH', seed);
      (game.host.settings as Settings).approachAssist = 1;
      const mode = game.mode as MiniRally;
      mode.home.userSetBias = 0;
      const me = game.seat.athlete;
      for (let f = 0; f < 120 * 60 && !checked; f++) {
        game.frame();
        const lt = game.sim.ball.lastTouch;
        if (lt?.kind === 'set' && lt.side === 1 && mode.home.touches === 2 && mode.home.setFor !== me && me.state === 'ground') {
          const run = mode.runGuide();
          if (!mode.runCue.plan) continue;
          expect(run?.from).toEqual({ x: lane.sx, z: lane.sz });
          expect(run?.target.kind).not.toBe('ball');
          checked = true;
        }
      }
    }
    expect(checked).toBe(true);
  }, 60_000);

  it('while our pass goes up the spot shows where your run starts; once your run is planned, where you take off', () => {
    const a = hitter(0, 6);
    expect(guideSpot({ kind: 'start', x: -4.85, z: 3.7, key: 'p' }, null)).toEqual({ x: -4.85, z: 3.7 });
    const { contact, tc } = contactAt(a, -4.05, 2.2);
    const p = new RunCue().update(hitter(), { kind: 'point', contact, tc, key: 'b' }, 0, NO_BALL)!;
    expect(guideSpot({ kind: 'point', contact, tc, key: 'b' }, p)).toEqual({ x: p.feet.x, z: p.feet.z });
    expect(guideSpot(null, null)).toBe(null);
  });

  it('the Spike Drill no longer flashes GO: the rings say when', () => {
    const game = headlessGame('spike', 'OH');
    for (let f = 0; f < 8 * 60; f++) game.frame();
    expect(game.said.filter((x) => x === 'go')).toEqual([]);
  });

  it('after your own pass, the rings are up for the set to you in the Mini Rally', () => {
    const r = passedAndSet();
    expect(r.set).toBe(true);
    expect(r.cued).toBe(true);
  }, 60_000);
});

describe('the spike lesson: your help level sets the run, and the reps you drive use it', () => {
  it('the help levels run from the whole run to none: full, medium, light, off', () => {
    expect(HELP_LEVEL_IDS.map((id) => HELP_LEVELS[id].approachAssist)).toEqual([1, 0.6, 0.3, 0, 0]);
  });

  it('in the lesson the approach assist helps in the reps you drive, never in the one the coach runs you through', () => {
    for (const [step, helped] of [
      [1, false],
      [2, true],
      [3, true],
    ] as const) {
      const game = headlessGame('spike', 'OH');
      (game.host.settings as Settings).approachAssist = 1;
      const host = game.host as unknown as { tutorial: object };
      host.tutorial = { ...host.tutorial, active: true, step };
      let fed = false;
      for (let f = 0; f < 8 * 60 && !fed; f++) {
        game.frame();
        fed = game.sim.ball.lastTouch?.kind === 'feed';
      }
      expect(fed).toBe(true);
      expect((game.mode as SpikeDrill).userAttack() !== null, `step ${step}`).toBe(helped);
    }
  });
});

describe('the approach assist: once you have gone up, and how fast it lets you go', () => {
  it('after you land, the assist leaves that ball alone', () => {
    const a = hitter();
    const assist = new ApproachAssist();
    const target = highBall(a);
    let t = 0;
    let pressed = false;
    let released = false;
    let wasUp = false;
    let afterLanding = 0;
    let steeredAfter = false;
    for (let i = 0; i < SIM.hz * 4; i++) {
      if (i % 2 === 0) {
        a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
        const steered = assist.frame(a, a.cmd, target, 0.6, t, NO_BALL);
        if (wasUp && a.state === 'ground') {
          afterLanding++;
          steeredAfter ||= steered;
        }
      }
      const p = assist.plan;
      if (p && !pressed && t >= p.tPress) {
        a.jumpPress();
        pressed = true;
      }
      if (pressed && !released && t >= assist.plan!.tPress + assist.plan!.hold) {
        a.jumpRelease();
        released = true;
      }
      t += DT;
      a.step(DT, t);
      if (a.state === 'air') wasUp = true;
    }
    expect(wasUp).toBe(true);
    expect(afterLanding).toBeGreaterThan(10);
    expect(steeredAfter).toBe(false);
  });

  it('a low strength never turns a walk into a sprint', () => {
    const a = hitter(-4.05, 0.7);
    const start: AttackTarget = { kind: 'start', x: -4.85, z: 6.5, key: 'pass' };
    const assist = new ApproachAssist();
    let t = 0;
    let top = 0;
    for (let i = 0; i < SIM.hz * 1.5; i++) {
      if (i % 2 === 0) {
        // walking (no Shift) the way the assist wants to go
        a.cmd = { moveX: 0, moveZ: 1, sprint: false, faceYaw: 0 };
        assist.frame(a, a.cmd, start, 0.05, t, NO_BALL);
      }
      t += DT;
      a.step(DT, t);
      top = Math.max(top, a.speed);
    }
    expect(top).toBeLessThan(a.stats.shuffleSpeed * 1.15);
  });
});
