import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { Athlete } from '../src/game/athlete';
import { headlessGame } from './headlessGame';

describe('a middle who goes up and is not set', () => {
  it('does not swing at nothing: the arm is let go, while the one who is set whips it through', () => {
    const F = 1 / 60;
    const unset: number[] = [];
    const set: number[] = [];
    for (const seed of [1, 3, 5]) {
      const g = headlessGame('rally', 'OH', seed, { autoUser: true });
      const { sim } = g;
      const seen = new Map<
        Athlete,
        { v: AthleteView; hand: THREE.Vector3; body: THREE.Vector3; most: number; lost: boolean; hit: boolean }
      >();
      while (sim.simTime < 90) {
        g.frame();
        const { ball } = sim;
        for (const a of sim.athletes) {
          if (a.isUser || a.role !== 'MB') continue;
          let q = seen.get(a);
          const v = q?.v ?? new AthleteView(a, makeKit(a.team, false, 1));
          a.interpolate(1);
          ball.interpolate(1, false);
          a.ballPos = ball.active ? ball.rpos : null;
          a.ballVel = ball.active ? ball.state.v : null;
          v.update(F, sim.simTime);
          v.root.updateMatrixWorld(true);
          const hand = v.rig.bones.handR.getWorldPosition(new THREE.Vector3());
          const body = v.rig.bones.chest.getWorldPosition(new THREE.Vector3());
          if (!q) seen.set(a, (q = { v, hand, body, most: 0, lost: false, hit: false }));
          const speed = (hand.distanceTo(q.hand) - body.distanceTo(q.body)) / F;
          [q.hand, q.body] = [hand, body];
          if (a.state === 'air' && v.hit.style) {
            // (from the arm drawn: on the way up both arms are thrown)
            if (sim.simTime - a.takeoffT > 0.25) q.most = Math.max(q.most, speed);
            q.lost ||= !!a.hitting?.lost;
            q.hit ||= a.action?.kind === 'swing';
          } else if (q.most > 0) {
            if (q.hit) set.push(q.most);
            else if (q.lost) unset.push(q.most);
            [q.most, q.lost, q.hit] = [0, false, false];
          }
        }
      }
    }
    expect(unset.length).toBeGreaterThanOrEqual(3);
    expect(set.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...unset)).toBeLessThan(10);
    expect(Math.min(...set)).toBeGreaterThan(11);
  }, 60_000);
});

describe('a hitter who stops on the plant', () => {
  it('stands up out of it before going anywhere, the feet under them all the way (Mini Rally)', () => {
    const F = 1 / 60;
    let stops = 0;
    let stood = 0;
    for (const seed of [3, 4]) {
      const g = headlessGame('rally', 'OH', seed, { autoUser: true });
      const { sim } = g;
      const views = new Map<Athlete, AthleteView>();
      const seen = new Set<unknown>();
      const speeds = new Map<Athlete, number>();
      const braking = new Set<unknown>();
      while (sim.simTime < 90) {
        g.frame();
        for (const a of sim.athletes) {
          if (a.isUser || a.role === 'S' || a.role === 'L') continue;
          let v = views.get(a);
          if (!v) views.set(a, (v = new AthleteView(a, makeKit(a.team, false, 1))));
          a.interpolate(1);
          v.update(F, sim.simTime);
          const cue = a.hitting;
          const before = speeds.get(a) ?? 0;
          speeds.set(a, a.speed);
          if (!cue?.lost || a.state !== 'ground' || sim.simTime < cue.plan.tPress + 0.3) continue;
          if (sim.simTime > cue.plan.tPress + 0.5) continue;
          if (!seen.has(cue.plan)) stops++;
          seen.add(cue.plan);
          // (one who came at a pipe's full run is still braking then: slowing down, not going anywhere)
          if (a.speed >= 1.2) {
            expect(a.speed).toBeLessThan(before);
            braking.add(cue.plan);
          }
          if (braking.has(cue.plan)) continue;
          stood++;
          v.root.updateMatrixWorld(true);
          const hips = v.rig.bones.hips.getWorldPosition(new THREE.Vector3());
          for (const b of ['footL', 'footR'] as const) {
            const foot = v.rig.bones[b].getWorldPosition(new THREE.Vector3());
            // (the plant's wide step may still be coming in on the first frames of it: up to 0.64)
            expect(Math.hypot(foot.x - hips.x, foot.z - hips.z)).toBeLessThan(0.65);
          }
        }
      }
    }
    expect(stops).toBeGreaterThanOrEqual(3);
    // (and most of them do stand: a handful of frames each)
    expect(stood).toBeGreaterThan(stops * 6);
  }, 60_000);
});
