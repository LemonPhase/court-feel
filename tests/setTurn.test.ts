import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BALL } from '../src/config';
import { solveApex } from '../src/physics/solve';
import { at, local, OUT, runSet, type Frame } from './setScenes';
import { DT, scene } from './scene';

// A set that does not go where the setter faces. What a court has: the setter's body turns with the set. "Rotate her body as she
// sets, not before she sets", and "create power with rotation rather than with the back or shoulders" (Smarter Volley, Technique
// Tuesday); "the setter's shoulders always point where the set will be going" (The Art of Coaching Volleyball); and off the net
// behind, "the body rotates in the direction of the set and the back now faces the target" (Volleyball Canada, Setting the C set).
// It was drawn with the hips, the chest and both feet square to the left pin to the last, and the two hands shoved out to the side
// ("bic looks super weird it sets to the side at an unnatural angle ... a static body and then a last second push of the hands").

const SETTERS = Array.from({ length: 8 }, (_, i) => i + 1);
const deg = (r: number) => (r * 180) / Math.PI;
/** how far (deg) a set going `v` is from the way `yaw` (rad off the setter's facing, + left) points */
const offTarget = (v: THREE.Vector3, yaw: number) => {
  const l = local(v);
  const to = Math.atan2(-l.right, l.fwd);
  return Math.abs(deg(Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw))));
};
const between = (frames: Frame[], a: number, b: number) => frames.filter((f) => f.t >= a && f.t <= b);

describe('a set to the side: the whole body goes with it', () => {
  it('a bic: the shoulders come round to the back-row hitter with the push, the hips under them, and the feet follow', () => {
    for (const id of SETTERS) {
      const { frames } = runSet({ out: OUT.bic, id });
      // the set is 50 degrees off the way the setter stood
      expect(offTarget(OUT.bic, 0)).toBeGreaterThan(40);
      const end = at(frames, 0.18);
      expect(offTarget(OUT.bic, end.chestYaw)).toBeLessThan(20);
      expect(deg(end.hipsYaw)).toBeGreaterThan(15);
      // (the shoulders lead the hips round, or go with them, by no more than a trunk twists)
      expect(deg(end.chestYaw - end.hipsYaw)).toBeGreaterThan(-3);
      expect(deg(end.chestYaw - end.hipsYaw)).toBeLessThan(35);
    }
  });

  it('it is one movement, not a stop and a shove: the trunk turns while the arms push, no faster than a trunk does', () => {
    for (const id of SETTERS) {
      const { frames } = runSet({ out: OUT.bic, id });
      // well on its way by the time the arms are out
      expect(deg(at(frames, 0.1).chestYaw)).toBeGreaterThan(12);
      for (let i = 1; i < frames.length; i++) {
        const rate = Math.abs(frames[i].chestYaw - frames[i - 1].chestYaw) / DT;
        // (a spiker's shoulders turn at 10 to 15 rad/s; a setter's less)
        expect(rate, `t ${frames[i].t.toFixed(3)}`).toBeLessThan(10);
      }
    }
  });

  it('your own set: the body is turning all the while the ball loads in your hands, it does not wait for the push', () => {
    for (const id of SETTERS) {
      const { frames } = runSet({ out: OUT.bic, id, absorb: true });
      // (the ball is in the hands for the last 0.15 s before the push)
      const load = between(frames, -0.13, 0);
      for (let i = 1; i < load.length; i++) expect(load[i].chestYaw).toBeGreaterThan(load[i - 1].chestYaw);
      expect(deg(at(frames, 0).chestYaw)).toBeGreaterThan(12);
      // and the hands turn with the shoulders: the ball stays between them
      const f = at(frames, -0.01);
      const mid = f.handL.clone().add(f.handR).multiplyScalar(0.5);
      expect(Math.hypot(mid.x - f.ball.x, mid.z - f.ball.z)).toBeLessThan(BALL.radius);
    }
  });

  it('before the touch the body gives nothing away: the same for a bic, a quick and a back set (an AI setter picks on the touch)', () => {
    const before = (out: THREE.Vector3) => between(runSet({ out, id: 3 }).frames, -0.4, -0.02).map((f) => f.pose);
    const quick = before(OUT.quick);
    expect(before(OUT.bic)).toEqual(quick);
    expect(before(OUT.back)).toEqual(quick);
  });

  it('behind and off the net the back turns to the target, the other way round: the head and chest never spin after the ball', () => {
    for (const out of [OUT.backBic, OUT.d])
      for (const id of SETTERS) {
        const { frames } = runSet({ out, id });
        const end = at(frames, 0.2);
        // (the ball goes to the left and behind: the chest turns to the right, so the back faces where it went)
        expect(deg(end.chestYaw)).toBeLessThan(-8);
        expect(offTarget(out, end.chestYaw + Math.PI)).toBeLessThan(offTarget(out, Math.PI) - 5);
        // and arched, as any back set
        // (from where the hips face now)
        const l = local(end.chestUp);
        expect(l.fwd * Math.cos(end.hipsYaw) - l.right * Math.sin(end.hipsYaw)).toBeLessThan(-0.15);
      }
  });

  it('the trunk leans after a set to the side: the near shoulder dips, the far one lifts', () => {
    for (const id of SETTERS) {
      const { frames } = runSet({ out: OUT.bic, id });
      const f = at(frames, 0.15);
      // (to the left: the left shoulder is the near one)
      expect(f.shoulderR.y - f.shoulderL.y).toBeGreaterThan(0.015);
    }
  });

  it('a set to where the setter faces does not turn them', () => {
    for (const id of SETTERS) {
      const { frames } = runSet({ out: OUT.front, id });
      // (each set finishes a hair different: `CHARACTER.set.vary.twist`)
      for (const f of between(frames, -0.3, 0.3)) expect(Math.abs(deg(f.hipsYaw))).toBeLessThan(5);
    }
  });

  it('it comes back round after it, at the pace a body turns, and is square again within a second', () => {
    const { frames } = runSet({ out: OUT.bic, id: 2, after: 1.4 });
    expect(Math.abs(deg(at(frames, 1.3).chestYaw))).toBeLessThan(8);
    for (let i = 1; i < frames.length; i++) expect(Math.abs(frames[i].hipsYaw - frames[i - 1].hipsYaw) / DT).toBeLessThan(10);
  });
});

describe('where a set is going, as the simulation says it', () => {
  it('your set loading in your hands says which hitter it is for, and a new pick while it loads moves it', () => {
    const at = { OH: { x: -4.05, y: 3.25, z: 0.9 }, PIPE: { x: -0.4, y: 3.25, z: 2.25 } };
    let pick: 'OH' | 'PIPE' = 'PIPE';
    const s = scene({
      drill: {
        setOptions: () => [
          { target: at.OH, apex: 4.9, hitter: null, label: 'OH', key: 'OH' },
          { target: at.PIPE, apex: 3.6, hitter: null, label: 'Bic', key: 'PIPE' },
        ],
        userSetsNext: () => true,
        setPick: () => pick,
        setPresses: () => 1,
        canServe: () => false,
      },
    });
    const a = s.athlete('S', 1, { x: 1.1, z: 0.65, yaw: Math.PI / 2 }, { user: true });
    const P = s.sim.contact.handsPoint(a, new THREE.Vector3());
    const v = { x: 0, y: 0, z: 0 };
    solveApex({ x: -1, y: 0.85, z: 6.4 }, P, 4.4, v, v);
    s.send({ from: { x: -1, y: 0.85, z: 6.4 }, v }, { athlete: null, kind: 'pass', side: 1 });
    const c = s.sim.contact.setCatch(a)!;
    while (s.sim.simTime + DT < c.t) s.step();
    s.sim.contact.pressSet(a, c.t);
    while (!a.action!.absorbing) s.step();
    s.step();
    expect(a.action!.sendTo).toEqual({ x: at.PIPE.x, z: at.PIPE.z });
    pick = 'OH';
    s.step();
    expect(a.action!.sendTo).toEqual({ x: at.OH.x, z: at.OH.z });
  });
});
