import { describe, expect, it } from 'vitest';
import { ASSIST, COURT } from '../src/config';
import { scene } from './scene';

// The help a player's dive gets on a chase into their free zone (FIVB 10.1.2, `ContactSystem.diveBall`):
// it may take a diver under the net out wide, never at the net over the court.

/** our first ball, a dig out wide of the +x antenna coming down at `to` on their side, and a player of ours at `at` */
function help(at: { x: number; z: number }, to = { x: 7, z: -3 }) {
  const s = scene({ hooks: { aimAssist: () => ASSIST.aim } });
  const me = s.athlete('OH', 1, at, { user: true });
  s.sim.ballLive = true;
  s.send({ from: { x: 6, y: 0.9, z: 2.5 }, to: { x: to.x, y: 0.2, z: to.z }, apex: 6 }, { athlete: null, kind: 'dig', side: 1 });
  s.sim.judge.played(s.sim.ball);
  s.sim.judge.arm(s.sim.ball);
  // on its way down, and past the net
  s.run(5, () => s.sim.ball.state.v.y < 0 && s.sim.ball.pos.z < 0 && s.sim.ball.pos.y < 3);
  me.place(at.x, at.z);
  expect(s.sim.chase).toEqual({ team: 1, sx: 1 });
  expect(me.chaseSide).toBe(1);
  return s.sim.contact.diveBall(me);
}

describe('the help a dive gets on a chase out wide', () => {
  it('from beside the court, under the net or round the post, the dive is helped at the ball', () => {
    expect(help({ x: 5.2, z: 1 }, { x: 5.6, z: -2.5 })).not.toBeNull();
    expect(help({ x: 7.5, z: 1 })).not.toBeNull();
  });

  it('from inside the court the way there is through the net: no help steers a dive at it', () => {
    expect(help({ x: 2.5, z: 1 })).toBeNull();
    expect(help({ x: -5.5, z: 0.5 })).toBeNull();
  });

  it('over there already, the dive is helped, behind their end line too', () => {
    expect(help({ x: 6, z: -2 })).not.toBeNull();
    expect(help({ x: 5.5, z: -(COURT.halfLength + 1.5) }, { x: 4.65, z: -(COURT.halfLength + 2) })).not.toBeNull();
  });
});
