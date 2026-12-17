import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, CONTACT, COURT, SIM, TIMING, type SetLevel } from '../src/config';
import { dumpOption } from '../src/game/callRuns';
import type { ContactEvent, SetOption } from '../src/game/contact';
import { SETTER_SPOT } from '../src/game/plays';
import { SetterCalls } from '../src/game/setterCalls';
import { solveApex } from '../src/physics/solve';
import { DT, scene } from './scene';

// The setter's dump (issue #186, "the setter's dump needs to be improved"). What a court has: a
// front-row setter goes up as for a jump set and, at the top, sends the second ball over with one
// hand (the far one from the net, behind the ball), from above the tape, flat or downward, to the
// open floor behind the block.
// From the floor, or under the tape, a ball cannot be sent down: it is pushed up and over with two
// hands, and it is slow.

const NET = COURT.netHeightMen;
const R = BALL.radius;

/**
 * A pass dropping onto the player's setter in the front row with the dump picked (key 5), in a real
 * simulation. The pass comes down `off` m off the net (default: the setter's spot) and they get
 * under it where the cues show; `jump`: Auto jump set is
 * on (default) and the body goes up for it; the right button goes down `press` s after the moment
 * the ball reaches the hand as the cues show it (default 0, a clean catch), and a ball that loads
 * in two hands is let go at the top of the bar. Returns the touch, how the ball left, and when and
 * where it came down.
 */
function dumpRep(o: { off?: number; jump?: boolean; press?: number; deep?: boolean; seed?: number; level?: SetLevel } = {}) {
  const calls = new SetterCalls();
  calls.frontRow = true;
  calls.press('DUMP');
  if (o.deep) calls.press('DUMP');
  const s = scene({
    seed: o.seed ?? 3,
    hooks: { setLevel: () => o.level ?? 'easy' },
    drill: {
      setOptions: (a) => {
        const opts: SetOption[] = [{ target: { x: -4.05, y: 3.25, z: 0.9 }, apex: 4.9, hitter: null, label: 'OH High', key: 'OH' }];
        const dump = dumpOption(calls, a, NET);
        if (dump) opts.push(dump);
        return opts;
      },
      userSetsNext: () => true,
      setPick: () => 'DUMP',
      setPresses: () => 1,
      canServe: () => false,
    },
  });
  const { sim } = s;
  const cs = sim.contact;
  const ball = sim.ball;
  const off = o.off ?? SETTER_SPOT.z;
  // facing the outside (-x), as a setter stands: the right shoulder to the net
  const a = s.athlete(
    'S',
    1,
    { x: SETTER_SPOT.x, z: off, yaw: Math.PI / 2 },
    { user: (o.jump ?? true) ? { autoJumpSet: () => true } : true },
  );
  // the pass: from the back court, down through the hands at the forehead of a setter `off` m off the net
  const P = cs.handsPoint(a, new THREE.Vector3());
  const v = { x: 0, y: 0, z: 0 };
  solveApex({ x: -1, y: 0.85, z: 6.4 }, { x: P.x, y: P.y, z: P.z }, 4.4, { x: 0, y: 0, z: 0 }, v);
  s.send({ from: { x: -1, y: 0.85, z: 6.4 }, v }, { athlete: null, kind: 'pass', side: 1 });
  // they get to the spot the cues show, as a player does (the first step tells the body whether it
  // goes up for it: Auto jump set)
  s.step();
  for (let k = 0; k < 4; k++) {
    const spot = cs.setSpot(a, { x: 0, y: 0, z: 0 });
    if (spot) a.place(spot.x, spot.z, Math.PI / 2);
  }
  let catchT = -1;
  let pressed = false;
  let ev: ContactEvent | null = null;
  let touchT = -1;
  let left: { x: number; y: number; z: number } | null = null;
  let oneHand = false;
  let hand: string | undefined;
  let airborne = false;
  let crossY = -1;
  let downT = -1;
  let down: { x: number; z: number } | null = null;
  for (let i = 0; i < SIM.hz * 6; i++) {
    const t = sim.simTime + DT;
    a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: Math.PI / 2 };
    if (!pressed) {
      // (the moment the cues show, re-read while the body goes up)
      const c = cs.setCatch(a);
      if (c) catchT = c.t;
      if (catchT > 0 && t >= catchT + (o.press ?? 0)) {
        cs.pressSet(a, catchT + (o.press ?? 0));
        pressed = true;
      }
    }
    const act = a.action;
    if (act && act.kind === 'set' && act.held && act.absorbing && t >= act.arriveT + TIMING.setLoad) {
      act.held = false;
      act.releaseT = act.arriveT + TIMING.setLoad;
    }
    const zBefore = ball.pos.z;
    s.step();
    if (!ev && s.touches.length) {
      ev = s.touches[0].ev;
      touchT = s.touches[0].t;
      left = { x: ball.vel.x, y: ball.vel.y, z: ball.vel.z };
      oneHand = !!a.action?.oneHand;
      hand = a.action?.oneHand;
      airborne = !a.grounded;
    }
    if (ev && crossY < 0 && zBefore > 0 && ball.pos.z <= 0) crossY = ball.pos.y;
    if (ev && (ball.pos.y <= R + 0.03 || s.touches.length > 1 || s.outcomes.length)) {
      downT = sim.simTime;
      down = { x: ball.pos.x, z: ball.pos.z };
      break;
    }
  }
  if (!ev || !left || !down) throw new Error('the ball was never dumped, or never came down');
  return {
    ev,
    /** how it left the hand (m/s), and the angle above level (rad; below 0: downward) */
    left,
    rise: Math.atan2(left.y, Math.hypot(left.x, left.z)),
    oneHand,
    /** which one-hand touch it was drawn as */
    hand,
    airborne,
    /** the ball's centre at the touch (m) */
    y: ev.point.y,
    crossY,
    /** from the touch to their floor (s), and where */
    flight: downT - touchT,
    down,
    target: cs.lastSet!.target,
  };
}

describe("the setter's dump: one hand, above the tape, at the top of the jump (issue #186)", () => {
  it('taken at the top of the jump it is met with one hand, the whole ball above the tape, and leaves flat: over the tape and on their floor in under 0.9 s', () => {
    const r = dumpRep();
    expect(r.ev.kind).toBe('tip');
    expect(r.ev.grade).toBe('Perfect');
    expect(r.airborne).toBe(true);
    expect(r.oneHand).toBe(true);
    // (the far hand, behind the ball: not the net hand's push from under it)
    expect(r.hand).toBe('dump');
    // the whole ball is over the tape in the hand: only from there can it go flat or down
    expect(r.y - R).toBeGreaterThan(NET);
    // flat: within a few degrees of level (it is pushed up into before: 3.6 m/s up, a lob)
    expect(r.rise).toBeLessThan(0.2);
    expect(r.crossY).toBeGreaterThan(NET + R);
    // a ball dropped from a hand over the tape takes 0.72 s to fall; pushed flat it is down in little more
    expect(r.flight).toBeLessThan(0.9);
    expect(r.down.z).toBeLessThan(0);
    expect(Math.hypot(r.down.x - r.target.x, r.down.z - r.target.z)).toBeLessThan(0.35);
  });
  it('from the floor the ball is under the tape and cannot be sent down: it stays the two-hand push, up and over, and slow', () => {
    const r = dumpRep({ jump: false });
    expect(r.ev.kind).toBe('tip');
    expect(r.airborne).toBe(false);
    expect(r.oneHand).toBe(false);
    expect(r.y - R).toBeLessThan(NET);
    expect(r.left.y).toBeGreaterThan(2);
    expect(r.crossY).toBeGreaterThan(NET + R);
    expect(r.flight).toBeGreaterThan(1);
    expect(r.down.z).toBeLessThan(0);
  });
  it('how tight the pass is decides how fast it is down: from over a metre off the net the same one-hand dump has to rise to clear the tape, and takes longer', () => {
    const tight = dumpRep({ off: 0.45 });
    const off = dumpRep({ off: 1.1 });
    expect(tight.oneHand).toBe(true);
    expect(off.oneHand).toBe(true);
    expect(tight.flight).toBeLessThan(0.8);
    expect(off.rise).toBeGreaterThan(tight.rise + 0.1);
    expect(off.flight).toBeGreaterThan(tight.flight + 0.06);
  });
  it('how clean the touch is decides it too: one only good (not green) comes off the hand looser, higher over the tape and later down', () => {
    const green = dumpRep();
    // (a press this early is good, not green: a one-hand ball has half the best green of the level)
    const good = dumpRep({ press: -0.05 });
    expect(green.ev.grade).toBe('Perfect');
    expect(good.ev.grade).toBe('Good');
    expect(good.oneHand).toBe(true);
    expect(good.crossY).toBeGreaterThan(green.crossY + 0.05);
    expect(good.flight).toBeGreaterThan(green.flight + 0.03);
  });
  it('far too early, the hand is not lifted over the tape for it: the net decides', () => {
    const r = dumpRep({ press: -0.1 });
    expect(r.ev.grade).toBe('Early');
    expect(r.oneHand).toBe(true);
    // (this one comes down on our side of the net)
    expect(r.down.z).toBeGreaterThan(0);
  });
  it('once the ball has come down past the hand the moment does not move on: a press a little late is late, meets the ball lower and is slower down', () => {
    const green = dumpRep();
    const late = dumpRep({ press: 0.02 });
    expect(late.oneHand).toBe(true);
    expect(late.y).toBeLessThan(green.y - 0.05);
    expect(late.y - R).toBeGreaterThan(NET);
    expect(late.flight).toBeGreaterThan(green.flight + 0.02);
  });
  it('pressed so late that the ball has dropped under the tape, two hands find it at the forehead: the push again, up and over', () => {
    const r = dumpRep({ press: 0.045 });
    expect(r.ev.kind).toBe('tip');
    expect(r.oneHand).toBe(false);
    expect(r.y - R).toBeLessThan(NET);
    expect(r.left.y).toBeGreaterThan(2);
    expect(r.flight).toBeGreaterThan(1);
  });
  it('the deep one is pushed, not swung at: no faster off the hand than a push goes, so it is in the air longer than the short one', () => {
    const short = dumpRep();
    const deep = dumpRep({ deep: true });
    expect(deep.oneHand).toBe(true);
    expect(Math.hypot(deep.left.x, deep.left.y, deep.left.z)).toBeLessThanOrEqual(CONTACT.dump.speed + 0.05);
    expect(deep.flight).toBeGreaterThan(short.flight);
    expect(deep.down.z).toBeLessThan(-6.5);
  });
});
