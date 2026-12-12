import { describe, expect, it } from 'vitest';
import { COURT } from '../src/config';
import { crossesOutside } from '../src/game/judge';
import { playBackTarget } from '../src/game/wideChase';
import { scene, type SentBy } from './scene';

// Who may chase a ball over the net outside the antenna (FIVB 2025-2028, 10.1.2): the team whose first
// hit (or block) sent it there, on that side, and only that. A second or third hit there is out as it
// crosses (10.1.2.3), and a ball over between the antennae is theirs (casebook 3.13.4).

const DIG: SentBy = { athlete: null, kind: 'dig', side: 1 };

/** a ball of the home team, sent from (x, z) on our side to (tx, tz), armed as the game arms a clean touch */
function sent(to: { x: number; z: number }, by: SentBy = DIG, before: SentBy[] = []) {
  const s = scene();
  for (const b of before) {
    s.send({ from: { x: 3.5, y: 1.0, z: 3.0 }, v: { x: 0, y: 5, z: 0 } }, b);
    s.sim.judge.played(s.sim.ball);
    s.sim.judge.arm(s.sim.ball);
  }
  s.send({ from: { x: 3.8 * Math.sign(to.x), y: 0.9, z: 2.5 }, to: { x: to.x, y: 0.2, z: to.z }, apex: 4.5 }, by);
  s.sim.judge.played(s.sim.ball);
  s.sim.judge.arm(s.sim.ball);
  s.step(1);
  return s;
}

describe('who may chase a ball out wide', () => {
  it('a first ball heading over outside the antenna opens a chase on that side for the team that sent it', () => {
    const s = sent({ x: 7.5, z: -3 });
    expect(s.sim.chase).toEqual({ team: 1, sx: 1 });
    // and still once it has crossed, out wide, until it is played back or comes down
    s.run(3, () => s.sim.ball.pos.z < -1);
    expect(s.sim.chase).toEqual({ team: 1, sx: 1 });
  });

  it('a ball off our block heading over outside the antenna can be chased too: a block is no hit', () => {
    const s = sent({ x: -7.5, z: -3 }, { athlete: null, kind: 'block', side: 1 });
    expect(s.sim.chase).toEqual({ team: 1, sx: -1 });
  });

  it('a second hit heading over wide opens none: it is out as it crosses', () => {
    const s = sent({ x: 7.5, z: -3 }, { athlete: null, kind: 'set', side: 1 }, [DIG]);
    expect(s.sim.chase).toBeNull();
  });

  it('a ball over between the antennae opens none: it is theirs', () => {
    const s = sent({ x: 2.0, z: -4 });
    expect(s.sim.chase).toBeNull();
  });

  it('a first ball that stays on our side opens none', () => {
    const s = sent({ x: 6.5, z: 2.0 });
    expect(s.sim.chase).toBeNull();
  });

  it('the play-back crosses back outside the same antenna and comes down on our side', () => {
    for (const from of [
      { x: 7.0, z: -3.0 },
      { x: 5.2, z: -1.0 },
      { x: 8.0, z: -0.5 },
      { x: 6.0, z: -6.0 },
    ])
      for (const sx of [1, -1] as const) {
        const f = { x: from.x * sx, z: from.z };
        const T = playBackTarget(f, sx, 1);
        const s = scene();
        s.send({ from: { x: f.x, y: 0.8, z: f.z }, to: T, apex: T.apex });
        let cross: number | null = null;
        let prev = s.sim.ball.pos.z;
        s.run(4, () => {
          const z = s.sim.ball.pos.z;
          if (cross === null && prev < 0 && z >= 0) cross = s.sim.ball.pos.x;
          prev = z;
          return s.sim.ball.events.some((e) => e.kind === 'floor');
        });
        expect(cross, `from ${f.x}, ${f.z}`).not.toBeNull();
        expect(crossesOutside(cross!)).toBe(true);
        expect(Math.sign(cross!)).toBe(sx);
        // (it crosses with room to spare for the pass's own error)
        expect(Math.abs(cross!) - COURT.antennaX).toBeGreaterThan(0.5);
        expect(s.sim.ball.pos.z).toBeGreaterThan(1);
      }
  });
});
