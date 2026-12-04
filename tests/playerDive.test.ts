import { describe, expect, it } from 'vitest';
import { ASSIST, CONTACT, SIM, TIMING } from '../src/config';
import { wrapAngle } from '../src/core/mathx';
import type { Action } from '../src/game/athlete';
import { idleIntent, type UserAction } from '../src/game/intent';
import { scene } from './scene';

// The player's dive: the pass button pressed twice. A player throws their body the way they are
// going; aim assist turns the body at the ball and holds an early dive back, and never moves the ball.

const FRAME = 1 / 60;
const STEPS = Math.round(FRAME * SIM.hz);
/** a double press: the second press this long after the first (s) */
const TAP = 0.1;

interface Dive {
  /** the ball comes down to a diver's hands this far from the player (m), this far round to their right (rad) */
  dist?: number;
  right?: number;
  /** the second press, this long (s) before the ball is down there */
  before?: number;
  /** the second press, this long (s) after the first */
  gap?: number;
  assist?: number;
  /** the stick (world x/z); none: standing, facing the net */
  move?: { x: number; z: number };
  /** pressed every frame once they are down */
  then?: UserAction;
}

/** a libero at (0, 6) facing the net, a ball dropping in front of them, and the pass button pressed twice */
function play(o: Dive = {}) {
  const { dist = 1.9, right = 0, before = 0.3, gap = TAP, assist = ASSIST.aim, move } = o;
  const s = scene({ dice: { roll: 0.5 }, hooks: { aimAssist: () => assist } });
  const me = s.athlete('L', 1, { x: 0, z: 6, yaw: 0 }, { user: true });
  const seat = s.sim.seats[0];
  const at = { x: Math.sin(right) * dist, y: CONTACT.diveLow, z: 6 - Math.cos(right) * dist };
  const T = 1.2;
  s.send({ from: { x: at.x, y: 3, z: at.z - 3 }, to: at, time: T }, { athlete: null, kind: 'free', side: -1 });
  const second = Math.round((T - before) / FRAME);
  const first = second - Math.round(gap / FRAME);
  let diveT = -1;
  let yaw = 0;
  /** everything their arms did on the floor */
  const onFloor = new Set<Action>();
  for (let f = 0; f < 150; f++) {
    const hands = idleIntent();
    if (move) Object.assign(hands, { moveX: move.x, moveZ: move.z, steering: true });
    if (f === first || f === second) hands.pressed.push('pass');
    if (f === first + 2 || f === second + 2) hands.released.push('pass');
    if (o.then && me.state === 'dive') hands.pressed.push(o.then);
    seat.hear(FRAME, hands);
    for (let i = 0; i < STEPS; i++) {
      s.step();
      if (me.state === 'dive' && diveT < 0) {
        diveT = s.sim.simTime;
        yaw = me.yaw;
      }
    }
    if (me.state === 'dive' && me.action) onFloor.add(me.action);
  }
  return {
    dived: diveT >= 0,
    /** how long after the second press the body went (s) */
    wait: diveT < 0 ? NaN : diveT - second * FRAME,
    /** how far round to the right the body went (rad) */
    right: -wrapAngle(yaw),
    touch: s.touches[0]?.ev,
    onFloor: [...onFloor].map((a) => a.kind),
  };
}

const deg = (d: number) => (d * Math.PI) / 180;

describe('the player dives with the pass button pressed twice', () => {
  it('goes to the floor and keeps up a ball out of reach on their feet', () => {
    const d = play();
    expect(d.dived).toBe(true);
    expect(d.touch?.form).toBe('dive');
    expect(d.touch?.athlete.isUser).toBe(true);
  });

  it('stays on their feet for two presses that are not a double press', () => {
    expect(play({ gap: TIMING.doublePress + 0.1 }).dived).toBe(false);
  });

  it('stays on their feet when the first press has already played the ball', () => {
    // a ball onto the standing platform, the second press just after it
    const d = play({ dist: 0.5, before: 0, gap: 0.25 });
    expect(d.touch?.form).toBe('platform');
    expect(d.dived).toBe(false);
  });

  it('goes the way they are moving, or straight ahead from standing, with no assist', () => {
    expect(play({ assist: 0 }).right).toBeCloseTo(0, 5);
    expect(play({ assist: 0, move: { x: 1, z: 0 } }).right).toBeCloseTo(Math.PI / 2, 5);
  });

  it('is on the floor: no block, swing or second pass until they are up', () => {
    for (const then of ['block', 'attack', 'pass'] as const) expect(play({ then }).onFloor).toEqual(['pass']);
  });
});

describe('aim assist helps the diver’s body', () => {
  it('turns the dive at a ball up to 30 degrees to either side', () => {
    for (const side of [-1, 1]) {
      const d = play({ right: side * deg(28) });
      expect(d.right).toBeCloseTo(side * deg(28), 1);
      expect(d.touch?.form).toBe('dive');
    }
  });

  it('turns it no further than that', () => {
    expect(play({ right: deg(80) }).right).toBeCloseTo(deg(30), 2);
    expect(play({ right: deg(-80) }).right).toBeCloseTo(deg(-30), 2);
  });

  it('holds a dive that is a bit early until the hands get there with the ball', () => {
    // a ball just in front: a dive this early slides past it
    const early = { dist: 1.4, before: 0.45 };
    const helped = play(early);
    expect(helped.wait).toBeGreaterThan(0.05);
    expect(helped.wait).toBeLessThanOrEqual(ASSIST.dive.wait + FRAME);
    expect(helped.touch?.form).toBe('dive');
    const alone = play({ ...early, assist: 0 });
    expect(alone.wait).toBeLessThan(FRAME + 1e-6);
  });

  it('holds it back for less with less assist', () => {
    const half = play({ dist: 1.4, before: 0.6, assist: ASSIST.aim / 2 });
    expect(half.wait).toBeGreaterThan(0.05);
    expect(half.wait).toBeLessThanOrEqual(ASSIST.dive.wait / 2 + FRAME);
  });

  it('does not hold a dive that is on time', () => {
    expect(play({ dist: 1.85, before: 0.3 }).wait).toBeLessThan(2 * FRAME);
  });

  it('is off at 0: the body goes at once, the way it was sent', () => {
    const d = play({ assist: 0, right: deg(28), before: 0.5 });
    expect(d.right).toBeCloseTo(0, 5);
    expect(d.wait).toBeLessThan(FRAME + 1e-6);
  });
});
