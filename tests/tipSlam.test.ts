import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BLOCK, SIM, TIMING } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import { idleIntent } from '../src/game/intent';
import { scene, type Scene } from './scene';

// A blocker hits a tip down: the block button held, and the attack button as the tip comes. FIVB:
// sent down off the hands it is a block (14.1.1), held it would be a catch (9.2.2). It costs the
// block whatever comes of it, so it is a read and not a button to press on every jump.

const FRAME = 1 / 60;
const STEPS = Math.round(FRAME * SIM.hz);
const JUMP = 0.2;
/** when their hitter touches the ball, and when it is at your hands after that (s) */
const HIT = JUMP + 0.62;
/** the block button, after the jump (s) */
const BLOCKS = 0.1;

interface Play {
  /** the attack button, this long (s) after their touch (negative: before it) */
  press?: number;
  /** ...and again after it, every so often (s) */
  again?: number;
  /** the block button is let go this long (s) after that press */
  letGo?: number;
  kind?: 'tip' | 'spike';
  /** where along the net (m) from your hands the ball comes, and how long (s) it is on its way down to the floor */
  x?: number;
  time?: number;
  /** how you stand: off the net (m), and turned away from it (rad) */
  z?: number;
  yaw?: number;
  /** the hands hidden, and when the block button goes down, after the jump (s) */
  hide?: boolean;
  blocks?: number;
}

function play(o: Play = {}) {
  const {
    press = 0.06,
    again = Infinity,
    letGo = Infinity,
    kind = 'tip',
    x = 0,
    time = 0.9,
    z = 0.45,
    yaw = 0,
    hide = false,
    blocks = BLOCKS,
  } = o;
  const s: Scene = scene({ dice: { roll: 0.5 }, hooks: { aimTargetFor: (a: Athlete, out: THREE.Vector3) => out.set(a.pos.x, 0, -4) } });
  const me = s.athlete('MB', 1, { x: 0, z, yaw }, { user: true });
  const hitter = s.athlete('OH', -1, { x, z: -1.3, yaw: Math.PI });
  s.send({ from: { x: x + 2, y: 2.4, z: -1 }, to: { x, y: 3, z: -0.8 }, time: 1.4 }, { athlete: null, kind: 'set', side: -1 });
  const seat = s.sim.seats[0];
  const at = (t: number) => Math.round(t / FRAME);
  let held = 0;
  let down = Infinity;
  let blocksAfter = 0;
  let folded = 0;
  for (let f = 0; f < 150; f++) {
    const hands = idleIntent();
    if (f === at(JUMP)) hands.pressed.push('jump');
    if (f === at(JUMP + 0.3)) hands.released.push('jump');
    if (f === at(JUMP + blocks)) hands.pressed.push('block');
    if (hide && f === at(JUMP + blocks) + 2) hands.keys.push('Digit4');
    const off = f >= at(HIT + press + letGo);
    if (f >= at(JUMP + blocks) && !off) hands.held.push('block');
    if (f === at(HIT + press + letGo)) hands.released.push('block');
    const since = f - at(HIT + press);
    if (since === 0 || (since > 0 && since % at(again) === 0 && me.state === 'air')) {
      hands.pressed.push('attack');
      hands.held.push('attack');
    } else if (since === 1 || (since > 1 && since % at(again) === 1)) hands.released.push('attack');
    if (f === at(HIT))
      s.send(
        kind === 'tip'
          ? { from: { x, y: 3, z: -0.75 }, to: { x, y: 0.1, z: 2 }, time }
          : { from: { x, y: 3.05, z: -0.75 }, v: { x: 0, y: -4.5, z: 20 } },
        { athlete: hitter, kind, side: -1 },
      );
    seat.hear(FRAME, hands);
    for (let i = 0; i < STEPS; i++) {
      if (yaw) me.yaw = yaw;
      s.step();
      const act = me.action;
      if (act?.slam && act.heldT !== undefined && !act.resolved) held += 1 / SIM.hz;
      if (me.state === 'air') folded = me.shapeTravel.hide.at;
      if (act?.slam && me.state !== 'air') down = Math.min(down, s.sim.simTime);
      if (act?.kind === 'block' && !act.slam && s.sim.simTime > HIT + press + 0.05) blocksAfter++;
    }
  }
  const ev = s.touches.find((t) => t.ev.athlete === me)?.ev;
  return { s, me, ev, held, blocksAfter, folded, out: s.outcomes[0]?.o };
}

describe('a blocker hits a tip down', () => {
  it('the ball goes down hard on their side, close to the net, and it is our point: a block, not one of our touches', () => {
    const { ev, out } = play();
    expect(ev?.kind).toBe('block');
    expect(ev?.fault).toBeUndefined();
    expect(ev!.speed).toBeGreaterThan(6);
    expect(out?.kind).toBe('in');
    expect(out?.side).toBe(-1);
    expect(Math.abs(out!.z)).toBeLessThan(3);
    expect(out?.winner).toBe(1);
  });

  it('wherever over the net it is met, it goes down away from it: never back under it to our side', () => {
    const met: number[] = [];
    for (const z of [0.3, 0.45, 0.6])
      for (const press of [0, 0.03, 0.06, 0.09, 0.12]) {
        const { ev, out } = play({ z, press });
        if (!ev) continue;
        met.push(ev.point.z);
        expect(out?.side, `z ${z}, pressed ${press}, met at ${ev.point.z.toFixed(2)}`).toBe(-1);
        expect(out!.z, `z ${z}, pressed ${press}, met at ${ev.point.z.toFixed(2)}`).toBeLessThan(ev.point.z - 0.2);
      }
    // (well over on their side, and nearly on the tape)
    expect(Math.min(...met)).toBeLessThan(-0.5);
    expect(Math.max(...met)).toBeGreaterThan(-0.3);
  });

  it('it is on the hands for less than a tenth of a second: any longer is a catch', () => {
    const { held } = play();
    expect(held).toBeGreaterThan(0.02);
    expect(held).toBeLessThan(0.1);
  });

  it('beside the hands the near one gets it, and a ball further out goes by', () => {
    expect(play({ x: 0.36 }).ev?.kind).toBe('block');
    expect(play({ x: 0.36 }).me.lastAction?.slam).toBe('right');
    expect(play({ x: -0.36 }).me.lastAction?.slam).toBe('left');
    expect(play({ x: 0.8 }).ev).toBeUndefined();
  });

  it('only a tip: a spike goes past hands that went down for it', () => {
    expect(play({ kind: 'spike', press: -0.05 }).ev).toBeUndefined();
  });

  it('pressed too early the hands are through before the ball is there: no touch, where the block would have had one', () => {
    expect(play({ press: -BLOCK.slam.window - 0.05 }).ev).toBeUndefined();
    const plain = play({ press: 5 });
    expect(plain.ev?.kind).toBe('block');
  });

  it('it can not be taken back: letting go, or pressing again and again, brings no block and no second try in that jump', () => {
    for (const o of [{ letGo: 0.03 }, { again: 0.1 }, { letGo: 0.05, again: 0.1 }]) {
      const r = play({ press: -BLOCK.slam.window - 0.05, ...o });
      expect(r.ev, JSON.stringify(o)).toBeUndefined();
      expect(r.blocksAfter).toBe(0);
    }
  });

  it('it ends the block: the hands are down by the shoulders by the time they land, where a plain block still has them up', () => {
    // (missed, or as late as a tip still leaves time to land from)
    for (const press of [-0.3, 0.06, 0.12]) expect(play({ press }).folded, `pressed ${press}`).toBeGreaterThan(0.9);
    const { me } = play({ press: -0.3 });
    expect(play({ press: 5 }).folded).toBe(0);
    expect(me.lastAction?.slam).toBeDefined();
    expect(me.lastAction?.miss).toBe(true);
  });

  it('it takes a block to do it: not from off the net, not turned away from it, not with the hands hidden or still down', () => {
    for (const o of [{ z: 1.6 }, { yaw: Math.PI / 2 }, { hide: true }]) {
      const r = play(o);
      expect(r.me.lastAction?.slam, JSON.stringify(o)).toBeUndefined();
    }
    // (both buttons at once as the tip is there: the arms need their time to come up)
    const late = play({ blocks: HIT - JUMP + 0.06, press: 0.06 });
    expect(late.me.lastAction?.contactT ?? Infinity).toBeGreaterThan(HIT + 0.06 + TIMING.blockArmTime - 1e-6);
  });
});
