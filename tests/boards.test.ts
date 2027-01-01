import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COURT, PLAYER, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { BOARD_H, BOARD_X, BOARD_Z, R } from '../src/physics/ball';
import { scene } from './scene';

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

// Over the boards (the hurdle): a player chasing a ball past the boards goes over them by
// themselves, lands behind them and can come back, as on a real court. Only then: a walk, a drift,
// or a run with no ball behind the boards still stops there.

const ROOM = PLAYER.boardRoom;
/** the front wall of the stands, as a line a player's centre stops `ROOM` short of */
const STANDS_X = COURT.halfWidth + COURT.freeZoneSide + COURT.standsSetback;
const STANDS_Z = COURT.halfLength + COURT.freeZoneEnd + COURT.standsSetback;

/** a centre within `ROOM` of a board's middle: the body would be in the boards */
function inBoards(x: number, z: number): boolean {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  return (Math.abs(ax - BOARD_X) < ROOM - 1e-9 && az < BOARD_Z + ROOM) || (Math.abs(az - BOARD_Z) < ROOM - 1e-9 && ax < BOARD_X + ROOM);
}

interface Run {
  a: Athlete;
  hurdled: boolean;
  /** steps on the floor with the body in the boards */
  inside: number;
  path: number[];
}

/** run an athlete from (x, z) with a fixed command for `secs`, the ball's spot past the boards given (or none) */
function run(
  opts: { side?: 1 | -1; x: number; z: number; moveX: number; moveZ: number; sprint?: boolean; open?: { x: number; z: number } | null },
  secs = 4,
  then?: (a: Athlete, t: number) => void,
): Run {
  const a = new Athlete('OH', opts.side ?? 1);
  a.place(opts.x, opts.z, 0);
  a.openBoard = opts.open ?? null;
  a.cmd = { moveX: opts.moveX, moveZ: opts.moveZ, sprint: opts.sprint ?? true, faceYaw: null };
  const r: Run = { a, hurdled: false, inside: 0, path: [] };
  for (let t = DT; t <= secs; t += DT) {
    then?.(a, t);
    a.step(DT, t);
    if (a.state === 'hurdle') r.hurdled = true;
    else if (inBoards(a.pos.x, a.pos.z)) r.inside++;
    r.path.push(a.pos.x, a.pos.y, a.pos.z);
  }
  return r;
}

describe('over the boards, after a ball past them', () => {
  it('a player sprinting at the end boards, with the ball coming down behind them, hurdles them and lands behind', () => {
    for (const side of [1, -1] as const) {
      const r = run({ side, x: 0, z: side * 12, moveX: 0, moveZ: side, open: { x: 0, z: side * 17 } });
      expect(r.hurdled).toBe(true);
      expect(r.a.state).not.toBe('hurdle');
      expect(Math.abs(r.a.pos.z)).toBeGreaterThanOrEqual(BOARD_Z + ROOM - 1e-9);
      expect(r.inside).toBe(0);
    }
  });

  it('a player sprinting at the side boards, with the ball behind them, goes over them too', () => {
    const r = run({ x: 5, z: 6, moveX: 1, moveZ: 0, open: { x: 10, z: 7 } });
    expect(r.hurdled).toBe(true);
    expect(r.a.pos.x).toBeGreaterThanOrEqual(BOARD_X + ROOM - 1e-9);
  });

  it('a ball past the other boards opens only those: a sprint at these boards stops at them', () => {
    const r = run({ x: 5, z: 6, moveX: 1, moveZ: 0, open: { x: -10, z: 7 } });
    expect(r.hurdled).toBe(false);
    expect(r.a.pos.x).toBeLessThanOrEqual(BOARD_X - ROOM + 1e-9);
  });

  it('a walk at the boards stops at them, even with the ball behind them', () => {
    const r = run({ x: 6, z: 6, moveX: 0.3, moveZ: 0, sprint: false, open: { x: 10, z: 7 } }, 6);
    expect(r.hurdled).toBe(false);
    expect(r.a.pos.x).toBeLessThanOrEqual(BOARD_X - ROOM + 1e-9);
  });

  it('letting go of the run just before the boards stops at them: nobody hurdles by drifting into them', () => {
    const r = run({ x: 4, z: 6, moveX: 1, moveZ: 0, open: { x: 10, z: 7 } }, 4, (a) => {
      if (a.pos.x > BOARD_X - ROOM - PLAYER.hurdle.takeoff - 0.6) a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: null };
    });
    expect(r.hurdled).toBe(false);
    expect(r.a.pos.x).toBeLessThanOrEqual(BOARD_X - ROOM + 1e-9);
  });

  it('letting go of a full sprint a stride before the boards stops at them too: the run alone does not carry anyone over', () => {
    for (const lead of [0.05, 0.2]) {
      const r = run({ x: 4, z: 6, moveX: 1, moveZ: 0, open: { x: 10, z: 7 } }, 4, (a) => {
        if (a.pos.x > BOARD_X - ROOM - PLAYER.hurdle.takeoff - lead) a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: null };
      });
      expect(r.hurdled).toBe(false);
      expect(r.a.pos.x).toBeLessThanOrEqual(BOARD_X - ROOM + 1e-9);
    }
  });

  it('from a standstill at the boards, pushing at them with the ball behind them, nobody hurdles: it takes a run-up', () => {
    const r = run({ x: BOARD_X - ROOM, z: 6, moveX: 1, moveZ: 0, open: { x: 10, z: 7 } }, 2);
    expect(r.hurdled).toBe(false);
    expect(r.a.pos.x).toBeLessThanOrEqual(BOARD_X - ROOM + 1e-9);
  });

  // (the slowest run that hurdles already carries the body clear by itself: the floor on the carry,
  // `gap / T` in `startHurdle`, is what lands a walk back over the boards clear of them, below)
  it('a hurdle from a slow run still carries the player clear of the boards', () => {
    const r = run({ x: BOARD_X - ROOM - 0.1, z: 6, moveX: 1, moveZ: 0, open: { x: 10, z: 7 } }, 2, (a, t) => {
      if (t <= DT) a.vel.set(PLAYER.hurdle.minSpeed + 0.05, 0, 0);
    });
    expect(r.hurdled).toBe(true);
    expect(r.a.pos.x).toBeGreaterThanOrEqual(BOARD_X + ROOM - 1e-9);
    expect(r.inside).toBe(0);
  });

  it('behind the boards, a player walking back to the court goes back over them', () => {
    const r = run({ x: BOARD_X + 0.7, z: 6, moveX: -0.4, moveZ: 0, sprint: false }, 6);
    expect(r.hurdled).toBe(true);
    expect(r.a.pos.x).toBeLessThanOrEqual(BOARD_X - ROOM + 1e-9);
    expect(r.inside).toBe(0);
  });

  it('behind the boards, a player does not go back over them while the ball is still back there', () => {
    const r = run({ x: BOARD_X + 0.7, z: 6, moveX: -0.4, moveZ: 0, sprint: false, open: { x: BOARD_X + 0.9, z: 6.5 } }, 3);
    expect(r.hurdled).toBe(false);
    expect(r.a.pos.x).toBeGreaterThanOrEqual(BOARD_X + ROOM - 1e-9);
    expect(r.inside).toBe(0);
  });

  it('behind the boards, the stands stop a player', () => {
    const r = run({ x: BOARD_X + 0.7, z: 6, moveX: 1, moveZ: 0, open: { x: 12, z: 7 } }, 3);
    expect(r.a.pos.x).toBeLessThanOrEqual(STANDS_X - ROOM + 1e-9);
    expect(r.a.pos.x).toBeGreaterThan(STANDS_X - ROOM - 0.05);
    const e = run({ x: 0, z: BOARD_Z + 0.7, moveX: 0, moveZ: 1, open: { x: 0, z: 19 } }, 3);
    expect(e.a.pos.z).toBeLessThanOrEqual(STANDS_Z - ROOM + 1e-9);
  });

  it('a run into a corner, with the ball past both boards, never leaves the body in the boards', () => {
    const r = run({ x: 6, z: 12, moveX: Math.SQRT1_2, moveZ: Math.SQRT1_2, open: { x: 9.8, z: 16.8 } });
    expect(r.hurdled).toBe(true);
    expect(r.inside).toBe(0);
  });

  it('the same run hurdles the same way twice', () => {
    const o = { x: 0, z: 12, moveX: 0.3, moveZ: 1, open: { x: 1, z: 17 } };
    expect(run(o).path).toEqual(run(o).path);
  });
});

describe('over the boards, in a rally', () => {
  it('a shanked dig coming down behind the side boards: an AI team-mate runs after it, hurdles them and plays it from behind them', () => {
    const sc = scene();
    const away = sc.team(-1);
    const digger = away.players.get('OH2')!;
    sc.send({ from: { x: -3, y: 1.0, z: -6 }, to: { x: -10.4, y: 0.11, z: -7.5 }, apex: 6.5 }, { athlete: digger, kind: 'dig', side: -1 });
    sc.sim.judge.arm(sc.sim.ball);
    const hurdled = new Set<Athlete>();
    let next: { by: Athlete; x: number } | null = null;
    sc.run(4, () => {
      for (const a of sc.sim.athletes) if (a.state === 'hurdle') hurdled.add(a);
      const lt = sc.sim.ball.lastTouch;
      if (lt?.athlete && lt.athlete !== digger) next = { by: lt.athlete, x: lt.athlete.pos.x };
      return next !== null || sc.outcomes.length > 0;
    });
    expect(next).not.toBeNull();
    const { by, x } = next!;
    expect(hurdled.has(by)).toBe(true);
    expect(Math.abs(x)).toBeGreaterThan(BOARD_X);
  });

  it('a ball behind the boards, below their top, is not played through them from the court side', () => {
    const sc = scene();
    const away = sc.team(-1);
    const S = away.players.get('S')!;
    // a ball dropping 0.3 m behind the side boards (and one 0.3 m in front of them), the setter stopped at the boards in front of it
    for (const [x, through] of [
      [BOARD_X + 0.3, true],
      [BOARD_X - 0.3, false],
    ] as const) {
      S.place(-(BOARD_X - ROOM), -7, Math.PI / 2);
      sc.send(
        { v: { x: 0, y: -1, z: 0 }, from: { x: -x, y: BOARD_H + R - 0.01, z: -7 } },
        { athlete: away.players.get('OH2')!, kind: 'dig', side: -1 },
      );
      const act = S.startAction('pass', sc.sim.simTime);
      let touched = false;
      for (let i = 0; i < 60 && !touched && sc.sim.ball.pos.y > 0.15; i++) {
        touched = sc.sim.contact.tryPass(S, act);
        sc.sim.ball.step(DT, sc.sim.env, sc.sim.simTime);
      }
      expect(touched).toBe(!through);
      S.endAction();
    }
  });

  it('nor from behind them: a player behind the boards does not play a low ball on the court side through them', () => {
    const sc = scene();
    const away = sc.team(-1);
    const S = away.players.get('S')!;
    // the mirror of the one above: the setter behind the side boards, facing the court, the ball
    // dropping 0.3 m in front of the boards (and one 0.3 m behind them, on the setter's side)
    for (const [x, through] of [
      [BOARD_X - 0.3, true],
      [BOARD_X + 0.3, false],
    ] as const) {
      S.place(-(BOARD_X + ROOM), -7, -Math.PI / 2);
      sc.send(
        { v: { x: 0, y: -1, z: 0 }, from: { x: -x, y: BOARD_H + R - 0.01, z: -7 } },
        { athlete: away.players.get('OH2')!, kind: 'dig', side: -1 },
      );
      const act = S.startAction('pass', sc.sim.simTime);
      let touched = false;
      for (let i = 0; i < 60 && !touched && sc.sim.ball.pos.y > 0.15; i++) {
        touched = sc.sim.contact.tryPass(S, act);
        sc.sim.ball.step(DT, sc.sim.env, sc.sim.simTime);
      }
      expect(touched).toBe(!through);
      S.endAction();
    }
  });

  it('a pass held through the hurdle plays the ball in the air over the boards, without waiting to land', () => {
    const sc = scene();
    const digger = sc.athlete('OH', -1, { x: -3, z: -6 });
    const a = sc.athlete('OH', -1, { x: -(BOARD_X - ROOM - 1.5), z: -7, yaw: Math.PI / 2 });
    a.cmd = { moveX: -1, moveZ: 0, sprint: true, faceYaw: null };
    a.vel.set(-6, 0, 0);
    // a shank coming down well behind the side boards opens them: the runner goes over
    sc.send(
      { from: { x: -4, y: 1.0, z: -7 }, to: { x: -(BOARD_X + 1.2), y: 0.11, z: -7 }, apex: 6 },
      { athlete: digger, kind: 'dig', side: -1 },
    );
    sc.sim.judge.arm(sc.sim.ball);
    expect(sc.run(1.5, () => a.state === 'hurdle')).toBe(true);
    // just after take-off, the ball drops onto the platform from a little above it
    sc.step();
    const P = sc.sim.contact.platformPoint(a, new THREE.Vector3());
    sc.send({ v: { x: 0, y: -1, z: 0 }, from: { x: P.x, y: P.y + 0.15, z: P.z } }, { athlete: digger, kind: 'dig', side: -1 });
    const act = a.startAction('pass', sc.sim.simTime);
    let touchedIn: string | null = null;
    for (let i = 0; i < 30 && touchedIn === null && a.state === 'hurdle'; i++) {
      if (sc.sim.contact.tryPass(a, act)) touchedIn = a.state;
      else sc.step();
    }
    expect(touchedIn).toBe('hurdle');
    expect(a.pos.y).toBeGreaterThan(0);
  });
});
