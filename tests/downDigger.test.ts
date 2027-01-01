import { describe, expect, it } from 'vitest';
import { scene } from './scene';

// A hard dig can end on the floor (`PLAYER.digFall`): the digger is held there for a second and more.

/** their tip drops `x` m to one side of the libero, who has dug `ago` s before it (null: has not) */
function tipAt(x: number, ago: number | null) {
  const s = scene({ seed: 5 });
  const home = s.team(1, { place: 'defense' });
  const libero = home.players.get('L')!;
  s.step(2);
  if (ago !== null) libero.passed(s.sim.simTime - ago, 26, { way: 'side', amount: 1, side: 1 });
  const to = { x: libero.pos.x + x, y: 0.4, z: libero.pos.z - 0.6 };
  s.send({ from: { x: to.x * 0.7, y: 2.8, z: -0.4 }, to, time: 1.05 }, { kind: 'tip', side: -1, athlete: null });
  s.run(1.2, () => s.touches.length > 0 || s.sim.ball.dead);
  return s.touches[0]?.ev.athlete ?? null;
}

describe('a digger still on the floor', () => {
  it('a tip beside the libero is theirs, and a team-mate goes for it while they are down from a dig', () => {
    let helped = 0;
    const spots = [1, 1.3, 1.6, 1.9];
    for (const x of spots) {
      expect(tipAt(x, null)?.role, `${x} m to the side, the libero up`).toBe('L');
      const by = tipAt(x, 0.1);
      if (by && by.role !== 'L') helped++;
    }
    expect(helped).toBeGreaterThanOrEqual(3);
  });
});
