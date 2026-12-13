import { describe, expect, it } from 'vitest';
import { COURT, PLAYER } from '../src/config';
import { scene, type Scene } from './scene';

// Out wide, players of both teams can end up in the same free zone. Nobody may get in the way of the
// team whose ball it is (FIVB 10.1.2.2, 11.4.1; casebook 3.13, 3.13.1): in a team's half its own
// players have the right of way and a player of the other team is moved out of their way, them
// untouched; on a legal chase into the other free zone the chaser has it, except against a player
// standing in their own court, who is where they are allowed to be.

/** our first ball going over outside the right antenna: our chase */
function chaseBall(s: Scene): void {
  s.send({ from: { x: 3.8, y: 0.9, z: 2.5 }, to: { x: 8.0, y: 0.2, z: -4.5 }, apex: 6 }, { athlete: null, kind: 'dig', side: 1 });
  s.sim.judge.played(s.sim.ball);
  s.sim.judge.arm(s.sim.ball);
  s.step();
  expect(s.sim.chase).toEqual({ team: 1, sx: 1 });
}

const gap = (a: { pos: { x: number; z: number } }, b: { pos: { x: number; z: number } }) =>
  Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

describe('the right of way out wide', () => {
  it('in their half their players have the right of way: you are moved, they are not', () => {
    const s = scene();
    const them = s.athlete('OH', -1, { x: 6.8, z: -2.0 });
    const me = s.athlete('OH', 1, { x: 6.8, z: -2.3 });
    s.step(2);
    expect(them.pos.x).toBeCloseTo(6.8, 9);
    expect(them.pos.z).toBeCloseTo(-2.0, 9);
    expect(gap(me, them)).toBeCloseTo(PLAYER.shoulder, 6);
  });

  it('in our half ours have it: their player who came round the post is moved', () => {
    const s = scene();
    const me = s.athlete('OH', 1, { x: 6.8, z: 2.0 });
    const them = s.athlete('OH', -1, { x: 6.9, z: 2.2 });
    s.step(2);
    expect(me.pos.x).toBeCloseTo(6.8, 9);
    expect(me.pos.z).toBeCloseTo(2.0, 9);
    expect(gap(me, them)).toBeCloseTo(PLAYER.shoulder, 6);
  });

  it('chasing a legal ball you have it in their free zone: their player is moved, you are not', () => {
    const s = scene();
    const me = s.athlete('OH', 1, { x: 6.8, z: -2.0 });
    const them = s.athlete('OH', -1, { x: 6.8, z: -2.3 });
    chaseBall(s);
    const at = { x: me.pos.x, z: me.pos.z };
    s.step();
    expect(me.pos.x).toBeCloseTo(at.x, 9);
    expect(me.pos.z).toBeCloseTo(at.z, 9);
    expect(gap(me, them)).toBeCloseTo(PLAYER.shoulder, 6);
  });

  it('a player in their own court keeps their spot against a chaser', () => {
    const s = scene();
    const them = s.athlete('OH', -1, { x: 4.4, z: -2.0 });
    const me = s.athlete('OH', 1, { x: 4.85, z: -2.0 });
    chaseBall(s);
    s.step(2);
    expect(them.pos.x).toBeCloseTo(4.4, 9);
    expect(gap(me, them)).toBeGreaterThanOrEqual(PLAYER.shoulder - 1e-6);
  });

  it('nothing is pushed across the net: blockers face to face are untouched', () => {
    const s = scene();
    const me = s.athlete('MB', 1, { x: 0.3, z: 0.22 });
    const them = s.athlete('MB', -1, { x: 0.3, z: -0.22 });
    s.step(4);
    expect(me.pos.x).toBeCloseTo(0.3, 9);
    expect(me.pos.z).toBeCloseTo(0.22, 9);
    expect(them.pos.x).toBeCloseTo(0.3, 9);
    expect(them.pos.z).toBeCloseTo(-0.22, 9);
  });

  it('a pushed body never ends up on their court or through the net', () => {
    // a chaser standing just outside their sideline is run into by their player coming out wide
    const s = scene();
    const me = s.athlete('OH', 1, { x: COURT.halfWidth + PLAYER.courtFoot, z: -0.6 });
    const them = s.athlete('OH', -1, { x: 7.0, z: -0.4 });
    s.run(1.5, () => {
      them.cmd.moveX = -1;
      them.cmd.sprint = true;
      return false;
    });
    // (the scene's invariants check every step that nobody stands on the other court)
    expect(me.pos.z).toBeLessThan(0);
    expect(gap(me, them)).toBeGreaterThan(PLAYER.shoulder - 0.05);
  });
});
