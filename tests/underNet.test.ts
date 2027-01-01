import { describe, expect, it } from 'vitest';
import { COURT, PLAYER } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import { FEET_OFF_NET } from '../src/game/netLimits';
import { routeVia } from '../src/game/netRoute';
import { scene, type Scene } from './scene';

// Where a player may go about the net (FIVB 2025-2028, 1.3.3, 10.1.2, 11.2; casebook 3.13, 3.18). In
// the court nothing changes: the feet stop short of the centre line. Out wide, once a point is on (its
// serve struck), a player goes round the post, and under the net or its cable only on their team's
// chase of a ball out there, on that side; before the serve and between points never (MatusGib,
// 2026-12-11). Over there the whole foot stays off the other team's court, and the posts and the
// referee's stand are solid.

/** a home player walked by hand: each step it pushes `dir` (world x/z, unit or less), at a run */
function walk(s: Scene, a: Athlete, dir: { x: number; z: number }, seconds: number, until?: () => boolean): void {
  s.run(seconds, () => {
    a.cmd.moveX = dir.x;
    a.cmd.moveZ = dir.z;
    a.cmd.sprint = true;
    return until?.() ?? false;
  });
}

/** our first ball, a dig going over the net outside the antenna on side `sx`: a chase there */
function chaseBall(s: Scene, sx: 1 | -1): void {
  s.send({ from: { x: sx * 3.8, y: 0.9, z: 2.5 }, to: { x: sx * 8.0, y: 0.2, z: -4.5 }, apex: 6 }, { athlete: null, kind: 'dig', side: 1 });
  s.sim.judge.played(s.sim.ball);
  s.sim.judge.arm(s.sim.ball);
  s.step();
  expect(s.sim.chase).toEqual({ team: 1, sx });
}

/** the other team's court, the lines included, under the whole foot of a body at (x, z) */
function onTheirCourt(a: Athlete): boolean {
  return (
    a.pos.z * a.side < 0 &&
    Math.abs(a.pos.x) < COURT.halfWidth + PLAYER.courtFoot - 1e-6 &&
    Math.abs(a.pos.z) < COURT.halfLength + PLAYER.courtFoot - 1e-6
  );
}

describe('the net, the posts and the other court', () => {
  it('in the court the feet still stop 0.22 m short of the centre line, chase or not', () => {
    const s = scene();
    const me = s.athlete('OH', 1, { x: 2, z: 1.5 });
    chaseBall(s, 1);
    walk(s, me, { x: 0, z: -1 }, 1.5);
    expect(me.pos.z).toBeCloseTo(FEET_OFF_NET, 6);
  });

  it('past the post you cross the centre line any time in a point', () => {
    const s = scene();
    s.sim.ballLive = true;
    const me = s.athlete('OH', 1, { x: 7.2, z: 2 });
    walk(s, me, { x: 0, z: -1 }, 2);
    expect(me.pos.z).toBeLessThan(-1.5);
    // (and round the referee's stand on the other side)
    const you = s.athlete('OH', 1, { x: -6.4, z: 2 });
    walk(s, you, { x: 0, z: -1 }, 2);
    expect(you.pos.z).toBeLessThan(-1.5);
  });

  it('under the net or its cable you do not go when there is no chase', () => {
    const s = scene();
    const me = s.athlete('OH', 1, { x: 4.9, z: 2 });
    walk(s, me, { x: 0, z: -1 }, 2);
    expect(me.pos.z).toBeCloseTo(FEET_OFF_NET, 6);
  });

  it('under the net only during your team’s chase, on that side', () => {
    const s = scene();
    const me = s.athlete('OH', 1, { x: 4.9, z: 1 });
    const there = s.athlete('OPP', 1, { x: -4.9, z: 1 });
    chaseBall(s, 1);
    walk(s, me, { x: 0, z: -1 }, 0.8);
    expect(me.pos.z).toBeLessThan(-0.5);
    // (not under the other end of the net: the ball went out this side)
    walk(s, there, { x: 0, z: -1 }, 0.5);
    expect(there.pos.z).toBeCloseTo(FEET_OFF_NET, 6);
  });

  it('the other team never goes under the net on our chase', () => {
    const s = scene();
    const them = s.athlete('OH', -1, { x: 4.9, z: -1 });
    chaseBall(s, 1);
    walk(s, them, { x: 0, z: 1 }, 0.8);
    expect(them.pos.z).toBeCloseTo(-FEET_OFF_NET, 6);
  });

  it('from their side you can always come back, the chase over', () => {
    const s = scene();
    const me = s.athlete('OH', 1, { x: 4.9, z: 1 });
    chaseBall(s, 1);
    walk(s, me, { x: 0, z: -1 }, 0.8);
    expect(me.pos.z).toBeLessThan(-0.5);
    // the ball is gone: no chase now
    s.sim.judge.disarm();
    s.sim.ball.active = false;
    s.step();
    expect(s.sim.chase).toBeNull();
    walk(s, me, { x: 0, z: 1 }, 1.5);
    expect(me.pos.z).toBeGreaterThan(FEET_OFF_NET);
  });

  it('a foot never lands on the opponent’s court, their sideline included', () => {
    const s = scene();
    s.sim.ballLive = true;
    const me = s.athlete('OH', 1, { x: 7.2, z: 1 });
    walk(s, me, { x: 0, z: -1 }, 1, () => me.pos.z < -3);
    // into their court from the side: stopped with the whole foot outside the sideline
    walk(s, me, { x: -1, z: 0 }, 2);
    expect(me.pos.x).toBeCloseTo(COURT.halfWidth + PLAYER.courtFoot, 6);
    // diagonally along it: still outside it, never on it
    let on = false;
    walk(s, me, { x: -0.7, z: -0.7 }, 3, () => (on = on || onTheirCourt(me)));
    expect(on).toBe(false);
    // and from behind their end line too
    const back = s.athlete('L', 1, { x: 0, z: -11 });
    walk(s, back, { x: 0, z: 1 }, 1);
    expect(back.pos.z).toBeCloseTo(-(COURT.halfLength + PLAYER.courtFoot), 6);
  });

  it('before the serve and between points their side is closed, past the post too: you stop at the net’s line', () => {
    const s = scene();
    const me = s.athlete('OH', 1, { x: 7.2, z: 2 });
    walk(s, me, { x: 0, z: -1 }, 2);
    expect(me.pos.z).toBeCloseTo(FEET_OFF_NET, 6);
    // the serve struck: the way round is open
    s.sim.ballLive = true;
    walk(s, me, { x: 0, z: -1 }, 2);
    expect(me.pos.z).toBeLessThan(-1.5);
    // the point over: still free to come home
    s.sim.ballLive = false;
    walk(s, me, { x: 0, z: 1 }, 5, () => me.pos.z > 1);
    expect(me.pos.z).toBeGreaterThan(FEET_OFF_NET);
  });

  it('the post and the referee’s stand are solid: you go round them', () => {
    for (const sx of [1, -1] as const) {
      const s = scene();
      const me = s.athlete('OH', 1, { x: sx * COURT.postX, z: 2 });
      walk(s, me, { x: 0, z: -1 }, 1.5);
      // stopped at the pad, on our side
      expect(me.pos.z).toBeGreaterThan(COURT.padRadius);
      expect(me.pos.z).toBeLessThan(0.6);
    }
    const s = scene();
    const R = COURT.refStand;
    const me = s.athlete('OH', 1, { x: COURT.postX + R.at, z: 2 });
    walk(s, me, { x: 0, z: -1 }, 1.5);
    expect(me.pos.z).toBeCloseTo(R.halfDepth + PLAYER.shoulder / 2, 6);
  });

  it('after a change of ends the referee’s stand is by the other post: solid there, and nothing where it stood', () => {
    // a match turns the hall at a change of ends (`setEnds` in src/world/arena.ts): the stand is drawn by the -x post then
    const R = COURT.refStand;
    const s = scene();
    s.sim.refSide = -1;
    const me = s.athlete('OH', 1, { x: -(COURT.postX + R.at), z: 2 });
    walk(s, me, { x: 0, z: -1 }, 1.5);
    expect(me.pos.z).toBeCloseTo(R.halfDepth + PLAYER.shoulder / 2, 6);
    // by the +x post, where it stood: the way round is open once a point is on
    s.sim.ballLive = true;
    const you = s.athlete('OH', 1, { x: COURT.postX + R.at, z: 2 });
    walk(s, you, { x: 0, z: -1 }, 2);
    expect(you.pos.z).toBeLessThan(-1.5);
  });

  it('the way round a post goes round the referee’s stand on the side it stands, and only there', () => {
    const R = COURT.refStand;
    const beyondStand = COURT.postX + R.at + R.back;
    for (const refSide of [1, -1] as const)
      for (const sx of [1, -1] as const) {
        const gate = routeVia({ x: sx * 5, z: 3 }, { x: sx * 5, z: -3 }, 1, 0, refSide).gate!;
        if (sx === refSide) expect(Math.abs(gate.x)).toBeGreaterThan(beyondStand);
        else expect(Math.abs(gate.x)).toBeLessThan(beyondStand);
        expect(Math.sign(gate.x)).toBe(sx);
      }
  });

  it('a body never stands inside a post, whichever way it runs at it', () => {
    for (let k = 0; k < 16; k++) {
      const th = (k / 16) * Math.PI * 2;
      const s = scene();
      if (Math.sin(th) <= 0) continue;
      const me = s.athlete('OH', 1, { x: -COURT.postX + Math.cos(th) * 1.5, z: Math.sin(th) * 1.5 });
      walk(s, me, { x: -Math.cos(th), z: -Math.sin(th) }, 1.5);
      const d = Math.hypot(me.pos.x + COURT.postX, me.pos.z);
      expect(d).toBeGreaterThanOrEqual(COURT.padRadius + PLAYER.shoulder / 2 - 1e-6);
    }
  });
});
