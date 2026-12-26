import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { Athlete } from '../src/game/athlete';
import { snapshotGame } from '../src/app/gameSnapshot';
import { headlessGame } from './headlessGame';
import type { Snapshot } from '../src/game/snapshot';
import { snapshotsApart } from './snapshotsApart';

const DT = 1 / 60;

/** an all-AI Mini Rally with everybody drawn, as the app's frame draws them */
function drawnRally(seed: number) {
  const game = headlessGame('rally', 'OH', seed, { autoUser: true });
  const views = new Map<Athlete, AthleteView>();
  for (const a of game.sim.athletes) views.set(a, new AthleteView(a, makeKit(a.team, a.role === 'L', 1)));
  const p = new THREE.Vector3();
  return {
    game,
    views,
    frame(): void {
      game.frame();
      const t = game.sim.simTime;
      for (const [a, v] of views) {
        a.interpolate(1);
        a.ballPos = game.sim.ball.active ? game.sim.ball.rpos : null;
        v.update(DT, t);
      }
    },
    /** where each body's head, hands, hips and feet are drawn */
    pose(): number[] {
      const out: number[] = [];
      for (const v of views.values()) {
        v.root.updateMatrixWorld(true);
        for (const n of ['head', 'handL', 'handR', 'hips', 'footL', 'footR'] as const)
          out.push(...v.rig.bones[n].getWorldPosition(p).toArray());
      }
      return out;
    },
    // (each goes on from the one before it, as the app's do: `last`)
    snapshot: (last: Snapshot | null = null) => snapshotGame([game.sim, game.mode, ...views.values()], [game.host], last),
  };
}

/**
 * Play until somebody comes down from a jump, `take` a snapshot every second on the way, and play on
 * for a moment: the snapshot is 2 to 4 s old then, and a body remembers a landing that is not yet.
 */
function afterALanding<T>(r: ReturnType<typeof drawnRally>, take: () => T): T {
  let landed = 0;
  for (const a of r.game.sim.athletes) a.onLand = () => landed++;
  const kept: T[] = [];
  for (let s = 0; s < 120; s++) {
    kept.push(take());
    landed = 0;
    for (let f = 0; f < 60; f++) r.frame();
    if (landed && s > 8) return kept[kept.length - 3];
  }
  throw new Error('nobody landed in two minutes of rally');
}

describe('a flashback puts the bodies back as well as the play (#62)', () => {
  it('everybody is drawn where they were, whoever has jumped and landed since', () => {
    for (const seed of [3, 11, 29]) {
      const r = drawnRally(seed);
      // (a pose on every step, by the clock: what the first run through looked like)
      const first = new Map<string, number[]>();
      const frame = r.frame;
      r.frame = () => {
        frame();
        first.set(r.game.sim.simTime.toFixed(4), r.pose());
      };
      let last: Snapshot | null = null;
      const snap = afterALanding(r, () => (last = r.snapshot(last)));
      const until = r.game.sim.simTime;
      snap.restore();
      const from = r.game.sim.simTime;
      expect(until - from).toBeGreaterThan(2);
      let worst = 0;
      while (r.game.sim.simTime < until - DT) {
        frame();
        const t = r.game.sim.simTime;
        const was = first.get(t.toFixed(4))!;
        // (the bones themselves are the drawing's: they ease in from the pose on screen)
        if (t - from > 0.5) r.pose().forEach((x, i) => (worst = Math.max(worst, Math.abs(x - was[i]))));
      }
      expect(worst, `seed ${seed}: m from where they were drawn`).toBeLessThan(0.02);
    }
  }, 60_000);

  it('a snapshot that goes on from the last holds the bodies as one taken afresh does, all through a Mini Rally', () => {
    const r = drawnRally(12);
    let last: Snapshot | null = null;
    let odd = 0;
    let objects = 0;
    for (let n = 0; n < 40; n++) {
      for (let f = 0; f < 20; f++) r.frame();
      last = r.snapshot(last);
      const d = snapshotsApart(last, r.snapshot());
      odd += d.odd;
      objects += d.objects;
    }
    expect(odd).toBe(0);
    expect(objects).toBeGreaterThan(60_000);
  }, 60_000);

  it('a body no snapshot knows (a new height built a new one) stays on the court too', () => {
    const r = drawnRally(3);
    const snap = afterALanding(r, () => snapshotGame([r.game.sim, r.game.mode], [r.game.host]));
    snap.restore();
    let far = 0;
    for (let f = 0; f < 60; f++) {
      r.frame();
      far = Math.max(far, ...r.pose().map(Math.abs));
    }
    expect(far, 'm from the middle of the court').toBeLessThan(30);
  }, 60_000);
});
