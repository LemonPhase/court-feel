import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CONTACT, COURT, SIM, TIMING } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import { stepBlockShape } from '../src/game/blockShape';
import { idleIntent, type UserAction } from '../src/game/intent';
import { swipes, winChance } from '../src/game/joust';
import { scene, type Scene } from './scene';

// The joust: a ball on top of the net that both teams have a hand on (FIVB 9.1.2.2, 9.1.2.3), and the
// lift that the same push is anywhere else (9.2.2). The player asks for it with both buttons.

const FRAME = 1 / 60;
const STEPS = Math.round(FRAME * SIM.hz);
const JUMP = 0.2;
/** when the hands go up for the ball, after the jump button (s): the ball is timed to be there then */
const MEET = 0.62;

interface Play {
  /** where along the net, and how far (m) off its plane on our side, the ball comes down */
  x?: number;
  off?: number;
  /** the buttons, in the order pressed: the second one `apart` s after the first */
  first?: UserAction;
  apart?: number;
  /** the second press, this long (s) before the ball is there */
  before?: number;
  /** a blocker across from it (false: nobody) */
  block?: boolean;
  /** the blocker takes the hands away (hides them) this long (s) after the jump: before the ball is there, or while it is held */
  pull?: number;
  /** every roll of the dice */
  roll?: number;
  /** where the player looks: along the net (x) and over it (z < 0) */
  look?: { x: number; z: number };
}

/** our own set coming down at the net, the player up for it with both buttons, a blocker up across from them */
function play(o: Play = {}) {
  const {
    x = 0,
    off = 0.05,
    first = 'attack',
    apart = 0.05,
    before = 0.12,
    block = true,
    pull = Infinity,
    roll = 0.5,
    look = { x: 0, z: -1 },
  } = o;
  const s: Scene = scene({
    dice: { roll },
    hooks: { aimTargetFor: (a: Athlete, out: THREE.Vector3) => out.set(a.pos.x + look.x * 3, 0, a.pos.z + look.z * 3) },
  });
  const me = s.athlete('OH', 1, { x, z: off + 0.55, yaw: 0 }, { user: true });
  const them = block ? s.athlete('MB', -1, { x, z: -0.35, yaw: Math.PI }) : null;
  const setter = s.athlete('S', 1, { x: x + 4, z: 2 });
  const seat = s.sim.seats[0];
  const at = JUMP + MEET;
  s.send({ from: { x: x + 1, y: 2.4, z: off + 0.3 }, to: { x, y: 2.95, z: off }, time: at }, { athlete: setter, kind: 'set', side: 1 });
  const second = Math.round((at - before) / FRAME);
  const one = second - Math.round(apart / FRAME);
  const other: UserAction = first === 'attack' ? 'block' : 'attack';
  let held = 0;
  let lowest = 9;
  for (let f = 0; f < 170; f++) {
    const hands = idleIntent();
    if (f === Math.round(JUMP / FRAME)) {
      hands.pressed.push('jump');
      them?.jumpPress();
    }
    if (f === Math.round((JUMP + 0.3) / FRAME)) {
      hands.released.push('jump');
      them?.jumpRelease();
    }
    if (them?.state === 'air' && !them.action) them.startAction('block', s.sim.simTime);
    if (them && f * FRAME >= JUMP + pull) them.blockShape = 'hide';
    if (f >= one) hands.held.push(first);
    if (f >= second) hands.held.push(other);
    if (f === one) hands.pressed.push(first);
    if (f === second) hands.pressed.push(other);
    seat.hear(FRAME, hands);
    for (let i = 0; i < STEPS; i++) {
      // (yours move in the player's own step: src/game/userActions.ts)
      if (them) stepBlockShape(them, 1 / SIM.hz);
      s.step();
      const c = s.sim.contact;
      if (c.joust) {
        held += 1 / SIM.hz;
        lowest = Math.min(lowest, s.sim.ball.pos.y);
      }
    }
  }
  const ev = s.touches.find((t) => t.ev.athlete === me)?.ev;
  return { s, me, them, ev, held, lowest, out: s.outcomes[0]?.o };
}

describe('a joust: both buttons, a ball on top of the net', () => {
  it('with a hand across from it the ball is held between them a quarter to a third of a second, then one of them wins it', () => {
    const { ev, held, lowest } = play();
    expect(ev?.shot).toBe('joust');
    expect(ev?.fault).toBeUndefined();
    expect(held).toBeGreaterThan(CONTACT.joust.hold[0] - 0.02);
    expect(held).toBeLessThan(CONTACT.joust.hold[1] + 0.02);
    // on top of the net the whole time
    expect(lowest).toBeGreaterThan(COURT.netHeightMen);
  });

  it('either button first is the same joust', () => {
    expect(play({ first: 'attack' }).ev?.shot).toBe('joust');
    expect(play({ first: 'block' }).ev?.shot).toBe('joust');
  });

  it('won, the ball drops on their side close to the net; lost, on ours, and out of play it is never our second touch', () => {
    const won = play({ roll: 0.3 });
    expect(won.ev?.note).toContain('Won');
    expect(won.out?.side).toBe(-1);
    expect(Math.abs(won.out!.z)).toBeLessThan(2);
    expect(won.out?.winner).toBe(1);
    const lost = play({ roll: 0.99 });
    expect(lost.ev?.note).toContain('Lost');
    expect(lost.out?.side).toBe(1);
    expect(lost.out?.winner).toBe(-1);
    // it came off them: our side has three hits of its own
    expect(lost.s.sim.ball.lastTouch?.side).toBe(-1);
  });

  it('looking out along the net near the sideline, a won joust is swept out past the antenna: their ball out', () => {
    const { me, ev, out } = play({ x: -3.6, look: { x: -1, z: -0.2 }, roll: 0.3 });
    expect(me.lastAction?.joust ?? me.action?.joust).toBe('swipe');
    expect(ev?.note).toContain('Won');
    expect(out?.kind).toBe('out');
    expect(out?.x).toBeLessThan(-COURT.halfWidth);
    expect(out?.winner).toBe(1);
  });

  it('there is no sweeping it out from the middle of the net', () => {
    expect(swipes(0.5, 1, -0.1)).toBe(false);
    expect(swipes(-3.6, -1, -0.1)).toBe(true);
    // (inwards)
    expect(swipes(-3.6, 1, -0.1)).toBe(false);
  });

  it('the same push off the net is a lift: nobody to push against, the ball goes with the hands', () => {
    const { ev, held } = play({ off: 0.8 });
    expect(ev?.fault).toBe('lift');
    expect(ev?.note).toContain('LIFT');
    // (told what was wrong, however near the push took it)
    for (const off of [0.45, 0.6, 0.8]) expect(play({ off }).ev?.note, `${off} m`).toContain('too far off the net');
    expect(held).toBeGreaterThan(0.1);
    expect(held).toBeLessThan(0.2);
  });

  it('a blocker who takes the hands away before the ball is there leaves you holding it alone: a lift', () => {
    const { ev, held } = play({ pull: 0.3 });
    expect(ev?.fault).toBe('lift');
    expect(ev?.note).toContain('nobody to push against');
    expect(held).toBeLessThan(CONTACT.joust.hold[0]);
  });

  it('...and so does one who takes them away in the middle of the push', () => {
    const { ev, held } = play({ pull: MEET + 0.02 });
    expect(ev?.fault).toBe('lift');
    expect(held).toBeGreaterThan(CONTACT.joust.carry.time);
  });

  it('your block is across from their push: the left button then does not turn it into a slam and fold it', () => {
    const s = scene({ dice: { roll: 0.5 } });
    const me = s.athlete('MB', 1, { x: 0, z: 0.5, yaw: 0 }, { user: true });
    const them = s.athlete('OH', -1, { x: 0, z: -0.6, yaw: Math.PI });
    const setter = s.athlete('S', -1, { x: 4, z: -2 });
    const seat = s.sim.seats[0];
    const at = JUMP + MEET;
    s.send({ from: { x: 1, y: 2.4, z: -0.35 }, to: { x: 0, y: 2.95, z: -0.05 }, time: at }, { athlete: setter, kind: 'set', side: -1 });
    let mine = 0;
    let pressed = false;
    for (let f = 0; f < 90; f++) {
      const hands = idleIntent();
      if (f === Math.round(JUMP / FRAME)) {
        hands.pressed.push('jump');
        them.jumpPress();
      }
      if (f === Math.round((JUMP + 0.3) / FRAME)) {
        hands.released.push('jump');
        them.jumpRelease();
      }
      if (f === Math.round((JUMP + 0.55) / FRAME)) hands.pressed.push('block');
      if (f >= Math.round((JUMP + 0.55) / FRAME)) hands.held.push('block');
      if (them.state === 'air' && !them.action && f * FRAME >= at - 0.12) s.sim.contact.startJoust(them);
      if (s.sim.contact.joust?.rival === me && !pressed) {
        hands.pressed.push('attack');
        pressed = true;
      }
      seat.hear(FRAME, hands);
      for (let i = 0; i < STEPS; i++) {
        s.step();
        if (s.sim.contact.joust?.rival === me) mine += 1 / SIM.hz;
        expect(me.action?.slam).toBeUndefined();
      }
    }
    expect(pressed).toBe(true);
    // the whole push long: it was never left alone with the ball
    expect(mine).toBeGreaterThan(CONTACT.joust.hold[0] - 0.02);
    expect(s.touches.some((t) => t.ev.fault === 'lift')).toBe(false);
  });

  it('there is no joust for a ball over an antenna or outside it: it is out already, not theirs to win', () => {
    for (const x of [COURT.antennaX, -COURT.antennaX, COURT.antennaX + 0.3]) {
      const { held, ev } = play({ x });
      expect(held, `at ${x}`).toBe(0);
      expect(ev?.grade, `at ${x}`).toBe('Miss');
      expect(ev?.fault, `at ${x}`).toBeUndefined();
    }
    expect(play({ x: COURT.antennaX - 0.4 }).held).toBeGreaterThan(0);
  });

  /** what the jumper was doing as the ball came down */
  let down: string | null = null;
  /** up at x = 0 with both buttons for a set to `x`; `then` once they are in the air. What they are told */
  const upFor = (x: number, then?: (s: Scene, setter: Athlete) => void, late = 0) => {
    const s = scene({ dice: { roll: 0.5 } });
    const me = s.athlete('OH', 1, { x: 0, z: 0.6, yaw: 0 }, { user: true });
    const setter = s.athlete('S', 1, { x: 4, z: 2 });
    s.send({ from: { x: 4, y: 2.4, z: 1 }, to: { x, y: 2.9, z: 0.1 }, time: 1.1 }, { athlete: setter, kind: 'set', side: 1 });
    down = null;
    for (let f = 0; f < 140; f++) {
      if (f === 40) then?.(s, setter);
      const hands = idleIntent();
      if (f === 6 + late) hands.pressed.push('jump');
      if (f === 24 + late) hands.released.push('jump');
      if (f === 34 + late) hands.pressed.push('attack', 'block');
      if (f >= 34 + late) hands.held.push('attack', 'block');
      s.sim.seats[0].hear(FRAME, hands);
      for (let i = 0; i < STEPS; i++) s.step();
      down ??= s.sim.ball.dead ? me.state : null;
    }
    // (no touch: the ball is still the setter's)
    expect(s.sim.ball.lastTouch?.athlete).toBe(setter);
    return s.touches.filter((t) => t.ev.athlete === me).map((t) => `${t.ev.kind} ${t.ev.grade} ${t.ev.shot}`);
  };

  it('hands that go up and never get to the ball are a miss, told once', () => {
    expect(upFor(2.4)).toEqual(['spike Miss joust']);
    // (up late: the ball is past them and on the floor before they are down. Told as it drops past, not as they land)
    for (const late of [44, 48]) {
      expect(upFor(1.4, undefined, late), `${late} frames later`).toEqual(['spike Miss joust']);
      expect(down).toBe('air');
    }
  });

  it('...but not for a ball the whistle has gone for, nor one a team-mate has hit by then', () => {
    let dead = false;
    const out = upFor(2.4, (s) => {
      s.sim.ball.callDead(s.sim.simTime);
      dead = s.sim.ball.dead;
    });
    expect(dead).toBe(true);
    // before: MISS came up after the whistle
    expect(out).toEqual([]);
    const theirs = upFor(2.4, (s, setter) =>
      s.send({ from: { x: 3, y: 2.6, z: 0.6 }, to: { x: 3, y: 0.2, z: -3 }, time: 0.9 }, { athlete: setter, kind: 'tip', side: 1 }),
    );
    expect(theirs).toEqual([]);
  });

  it('on the net with nobody across from it, it goes over short: no lift', () => {
    const { ev, out } = play({ block: false });
    expect(ev?.fault).toBeUndefined();
    expect(ev?.kind).toBe('tip');
    expect(out?.side).toBe(-1);
    expect(out?.kind).toBe('in');
  });

  it('the push that is on the ball as it gets there beats the hands that went up long before it', () => {
    const push = (before: number) => {
      // the dice at which the push stops winning is how likely it was to win
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        if (play({ before, roll: mid }).ev?.note.startsWith('Won')) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const onTime = push(TIMING.joustArm + 0.05);
    expect(onTime).toBeGreaterThan(push(0.4) + 0.1);
    expect(onTime).toBeGreaterThan(0.6);
  });

  it('even pushes are a coin toss, and a much stronger one nearly always wins', () => {
    expect(winChance(0.6, 0.6)).toBe(0.5);
    expect(winChance(1, 0.4)).toBeGreaterThan(0.95);
  });
});
