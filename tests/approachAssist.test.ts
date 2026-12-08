import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sanitizeSettings } from '../src/app/settings';
import { ASSIST, CONTACT, DEFAULT_SETTINGS, PLAYER, SIM, type Settings } from '../src/config';
import { ghostTrack, isInsideRun, planToPoint, simulateApproach, type ApproachPlan } from '../src/game/approach';
import {
  APPROACH_CHOICES,
  ApproachAssist,
  rallyAttackPhase,
  recommendedApproachAssist,
  type AttackTarget,
} from '../src/game/approachAssist';
import type { MiniRally } from '../src/game/modes/miniRally';
import { laneFor } from '../src/game/plays';
import { Athlete } from '../src/game/athlete';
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
function assistedRep(pos: 'OH' | 'MB', s: number, helped = true) {
  const game = headlessGame('spike', pos);
  // (the drill sees only its own settings; the seat reads this one)
  (game.host.settings as Settings).approachAssist = s;
  const me = game.seat.athlete;
  const start = me.pos.clone();
  let moved = 0;
  let pressAt = -1;
  let releaseAt = -1;
  let atTop = Infinity;
  let rising = false;
  const ideal = new THREE.Vector3();
  for (let f = 0; f < 12 * 60; f++) {
    const hands = { ...idleIntent(), yaw: game.seat.intent.yaw, helped };
    const p = game.seat.approach.plan;
    if (p && pressAt < 0 && me.state === 'ground' && game.sim.simTime >= p.tPress - 1 / 120) {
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
  return { atTop, moved };
}

describe('the approach assist in the Spike Drill', () => {
  it('with full approach assist a hitter who only jumps meets a high ball to the outside at the top of the jump', () => {
    expect(assistedRep('OH', 1).atTop).toBeLessThan(CONTACT.spikeReach);
  });
  it('with full approach assist the middle who only jumps meets the quick', () => {
    expect(assistedRep('MB', 1).atTop).toBeLessThan(CONTACT.spikeReach);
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
    playingIt: false,
    ourSide: true,
    touches: 1,
    byMe: false,
    setForMe: false,
    setForThisTouch: false,
  };
  it("when our pass goes up, a front-row hitter who isn't playing it goes to their run's start", () => {
    expect(rallyAttackPhase(facts)).toBe('start');
  });
  it('the passer is not sent anywhere while they play it', () => {
    expect(rallyAttackPhase({ ...facts, byMe: true })).toBe(null);
    expect(rallyAttackPhase({ ...facts, playingIt: true })).toBe(null);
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
});

describe('the spike lesson asks how much help you want with your run', () => {
  it('a clean lesson recommends a light hand on the run, a hard one more', () => {
    const labels = APPROACH_CHOICES.map((c) => c.label);
    expect(labels).toEqual(['Off', 'Light', 'Medium', 'Full']);
    expect(APPROACH_CHOICES.map((c) => c.value)).toEqual([0, 0.3, 0.6, 1]);
    expect(recommendedApproachAssist(true)).toBe(0.3);
    expect(recommendedApproachAssist(false)).toBe(0.6);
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
