import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import { stepFacing } from '../src/ai/brain';
import { wrapAngle, yawFromDir } from '../src/core/mathx';
import type { MiniRally } from '../src/game/modes/miniRally';
import { headlessGame } from './headlessGame';
import { scene } from './scene';

const F = AI.footwork;
/** how far (rad) a facing is from the way of travel */
const off = (face: number, dx: number, dz: number) => Math.abs(wrapAngle(face - yawFromDir(dx, dz)));

describe('footwork: nobody runs backwards (AI.footwork)', () => {
  it('a move away from the ball it watches is a side step or a cross step: the hips at most `back` off the way', () => {
    // facing the net (-z) from our court, every way of going back and to the sides, a few metres
    for (let deg = -180; deg <= 180; deg += 15) {
      const dx = Math.sin((deg * Math.PI) / 180) * 3;
      const dz = Math.cos((deg * Math.PI) / 180) * 3;
      const face = stepFacing(AI.footwork, 0, dx, dz);
      expect(off(face, dx, dz), `${deg}°`).toBeLessThanOrEqual(F.back + 1e-9);
    }
  });

  it('a move the eyes already go with keeps its facing (forward, sideways, a little back)', () => {
    expect(stepFacing(AI.footwork, 0, 0, -3)).toBe(0);
    expect(stepFacing(AI.footwork, 0, 3, 0)).toBe(0);
    expect(stepFacing(AI.footwork, 0, -3, 0)).toBe(0);
  });

  it('the last half step settles square to what it watches: no turn on the spot as it arrives', () => {
    expect(stepFacing(AI.footwork, 0, 0, F.square)).toBe(0);
    // and over the step before that it comes round gradually
    const mid = stepFacing(AI.footwork, 0, 0, 1.5 * F.square);
    expect(Math.abs(mid)).toBeGreaterThan(0);
    expect(Math.abs(mid)).toBeLessThan(Math.abs(stepFacing(AI.footwork, 0, 0, 3)));
  });

  it('straight away from what it watches it keeps the side it has opened to, not flipping each step', () => {
    // a body already turned a little to its right (yaw < 0) opens to the right, and to the left the other way
    const right = stepFacing(AI.footwork, 0, 0, 3, 3, -0.2);
    const left = stepFacing(AI.footwork, 0, 0, 3, 3, 0.2);
    expect(Math.sign(right)).toBe(-1);
    expect(Math.sign(left)).toBe(1);
    // and once opened, a little the other way of the ball does not swing it round
    expect(Math.sign(stepFacing(AI.footwork, 0.1, 0, 3, 3, right))).toBe(-1);
  });
});

// MatusGib, 2026-12-23: "a lot of micro adjustments with their entire body rotating last second"
describe('what a player is told to face does not go there and back (`AI.footwork`, `AI.chase`)', () => {
  it('a step back is taken facing the ball: the hips open for a longer way only, and as far as it is long', () => {
    const back = (d: number) => Math.abs(stepFacing(F, 0, 0, d));
    expect(back(F.square)).toBe(0);
    expect(back(1)).toBeLessThan(0.5);
    expect(back(3)).toBeGreaterThan(1);
    for (let d = 0.5; d < 3; d += 0.1) expect(back(d + 0.1)).toBeGreaterThanOrEqual(back(d));
  });

  it('a passer with the time for a side step takes it, the chest to the ball; one with none turns and runs', () => {
    /** how far (rad) the passer's body turns from the server before it passes a ball two metres across */
    const turned = (time: number) => {
      const s = scene({ seed: 5 });
      const us = s.team(1, { place: 'receive' });
      const L = us.players.get('L')!;
      const { x, z } = L.pos;
      const from = { x: x * 0.5, y: 3, z: -9 };
      s.send({ from, to: { x: x + 2, y: 0.1, z }, time }, { kind: 'serve', side: -1, athlete: null });
      let most = 0;
      s.run(time, () => {
        if (L.sent) most = Math.max(most, Math.abs(wrapAngle(L.yaw - Math.atan2(-(from.x - L.pos.x), -(from.z - L.pos.z)))));
        return s.touches.length > 0;
      });
      return most;
    };
    expect(turned(1.4)).toBeLessThan(0.6);
    expect(turned(1.1)).toBeGreaterThan(0.8);
  });

  it('on the run to one spot and sent to another three metres to the side, they side-step there: no running on, turned away', () => {
    const s = scene({ seed: 5 });
    const us = s.team(1, { place: 'defense' });
    const L = us.players.get('L')!;
    const b = us.brains.get(L)!;
    // (a ball high over their side: in play, and nobody's to go for)
    s.send({ from: { x: 0, y: 2, z: -5 }, to: { x: 0, y: 2, z: -5 }, apex: 14 }, { kind: 'pass', side: -1, athlete: null });
    L.place(-4, 8, 0);
    /** kept on its way to a spot for `seconds`: the least its body is turned from that way after a first half second (rad) */
    const go = (x: number, z: number, seconds: number, after = 0.5) => {
      let least = Math.PI;
      const t0 = s.sim.simTime;
      s.run(seconds, () => {
        b.job = 'base';
        b.spot = { x, z };
        b.due = 0;
        const way = yawFromDir(x - L.pos.x, z - L.pos.z);
        if (s.sim.simTime - t0 > after && Math.hypot(x - L.pos.x, z - L.pos.z) > 0.6)
          least = Math.min(least, Math.abs(wrapAngle(L.yaw - way)));
        return false;
      });
      return least;
    };
    expect(go(4, 8, 0.8)).toBeLessThan(0.2);
    expect(go(L.pos.x - 3, 8, 0.9)).toBeGreaterThan(1.2);
  });

  it('nobody leaves the spot they are on for a base spot before their own set is read (`AI.cover.read`)', () => {
    const g = headlessGame('rally', 'OH', 11, { autoUser: true });
    const { home, away } = g.mode as MiniRally;
    const { ball } = g.sim;
    let sets = 0;
    let was: { b: { job: string; spot: { x: number; z: number } }; x: number; z: number }[] = [];
    let set = ball.lastTouch;
    while (g.sim.simTime < 60) {
      g.frame();
      const lt = ball.lastTouch;
      const team = lt?.side === 1 ? home : away;
      if (lt?.kind === 'set' && lt !== set) sets++;
      set = lt;
      if (lt?.kind === 'set' && g.sim.simTime - lt.t < AI.cover.read - 1 / 60)
        for (const q of was) {
          if (![...team.brains.values()].includes(q.b as never) || q.b.job !== 'base') continue;
          expect(Math.hypot(q.b.spot.x - q.x, q.b.spot.z - q.z), `${g.sim.simTime.toFixed(2)} s`).toBeLessThan(0.01);
        }
      else
        was = [...home.brains.values(), ...away.brains.values()]
          .filter((b) => b.job === 'base')
          .map((b) => ({ b, x: b.spot.x, z: b.spot.z }));
    }
    expect(sets).toBeGreaterThan(4);
  });
});
