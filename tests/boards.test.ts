import { describe, expect, it } from 'vitest';
import { PLAYER, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { BOARD_X, BOARD_Z } from '../src/physics/ball';

// The boards round the free zone are a wall to a player as they are to the ball: someone who runs
// after a shanked ball stops at them. Before, a player's limit was 2.4 m past the side boards and
// 0.4 m past the end ones, so they ran through them.

const DT = 1 / SIM.hz;
/** the nearest an athlete's centre comes to the boards' centre line */
const LIMIT_X = BOARD_X - PLAYER.boardRoom;
const LIMIT_Z = BOARD_Z - PLAYER.boardRoom;

/** sprint one way for `secs` and return the athlete */
function sprint(side: 1 | -1, x: number, z: number, moveX: number, moveZ: number, secs = 5): Athlete {
  const a = new Athlete('OH', side);
  a.place(x, z, 0);
  a.cmd = { moveX, moveZ, sprint: true, faceYaw: null };
  for (let t = DT; t <= secs; t += DT) a.step(DT, t);
  return a;
}

describe('the boards stop the players', () => {
  it('a player sprinting at the side boards stops in front of them, on either sideline', () => {
    for (const dir of [1, -1]) {
      const a = sprint(1, dir * 5, 6, dir, 0);
      expect(Math.abs(a.pos.x)).toBeLessThanOrEqual(LIMIT_X + 1e-9);
      expect(Math.abs(a.pos.x)).toBeGreaterThan(LIMIT_X - 0.05);
    }
  });

  it('a player sprinting at the end boards stops in front of them, on both teams', () => {
    for (const side of [1, -1] as const) {
      const a = sprint(side, 0, side * 12, 0, side);
      expect(Math.abs(a.pos.z)).toBeLessThanOrEqual(LIMIT_Z + 1e-9);
      expect(Math.abs(a.pos.z)).toBeGreaterThan(LIMIT_Z - 0.05);
    }
  });

  it('a player held against the boards stands still there, not running on the spot', () => {
    const a = sprint(1, 5, 6, 1, 0);
    expect(Math.abs(a.vel.x)).toBe(0);
    expect(a.speed).toBeLessThan(0.1);
  });

  it('a player sprinting into a corner stays inside both boards', () => {
    const a = sprint(1, 6, 12, Math.SQRT1_2, Math.SQRT1_2);
    expect(Math.abs(a.pos.x)).toBeLessThanOrEqual(LIMIT_X + 1e-9);
    expect(Math.abs(a.pos.z)).toBeLessThanOrEqual(LIMIT_Z + 1e-9);
  });

  it('the whole free zone stays open: a serve can be taken from its far end (FIVB 12.4.3)', () => {
    expect(LIMIT_Z).toBeGreaterThan(9 + 6.5);
    expect(LIMIT_X).toBeGreaterThan(4.5 + 4);
  });
});
