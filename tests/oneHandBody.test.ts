import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { BALL } from '../src/config';
import { at, local, OUT, runSet, type Frame } from './setScenes';

// The one-hand set (a ball over the tape: oneHandSet.test.ts), as the body shows it. The setter faces
// the left pin, so the right arm is the net arm; the right in the setter's own frame is towards the net.

const IDS = Array.from({ length: 12 }, (_, i) => i + 1);
const KINDS = ['front', 'back'] as const;
const run = (kind: (typeof KINDS)[number], id: number) => runSet({ out: kind === 'back' ? OUT.back : OUT.quick, oneHand: kind, id }).frames;
const rel = (v: THREE.Vector3, from: THREE.Vector3) => local(v.clone().sub(from));
const onBall = (f: Frame, tip: THREE.Vector3) => tip.distanceTo(f.ball) - BALL.radius;

describe('the one-hand set, as the body shows it', () => {
  it('only the net hand is on the ball, its finger pads on it; the other arm is down beside the body, out to the court side', () => {
    for (const kind of KINDS)
      for (const id of IDS) {
        const f = at(run(kind, id), 0);
        const why = `${kind} set, setter ${id}`;
        for (const n of ['index', 'middle', 'ring'] as const) expect(Math.abs(onBall(f, f.tipsR[n])), `${why}: ${n}`).toBeLessThan(0.03);
        expect(f.handR.distanceTo(f.ball), why).toBeLessThan(BALL.radius + 0.08);
        expect(f.wristL.distanceTo(f.ball), why).toBeGreaterThan(0.6);
        expect(f.wristL.y, why).toBeLessThan(f.shoulderL.y);
        expect(rel(f.wristL, f.shoulderL).right, why).toBeLessThan(-0.3);
      }
  });

  it('the net arm reaches up beside the head, the palm up under the ball', () => {
    for (const kind of KINDS)
      for (const id of IDS) {
        const f = at(run(kind, id), 0);
        const why = `${kind} set, setter ${id}`;
        expect(f.wristR.y - f.head.y, why).toBeGreaterThan(0.3);
        expect(rel(f.wristR, f.head).right, why).toBeGreaterThan(0.1);
        expect(f.palmR.y, why).toBeGreaterThan(0.8);
        expect(f.handR.y, why).toBeLessThan(f.ball.y);
      }
  });

  it('the trunk tips away from the net, lifting the net shoulder to the ball', () => {
    for (const kind of KINDS)
      for (const id of IDS) expect(local(at(run(kind, id), 0).chestUp).right, `${kind} set, setter ${id}`).toBeLessThan(-0.15);
  });

  it('a push to the middle in front: the hand goes on forward, the palm towards it; a flick back: over the head, the palm back and the back arched', () => {
    for (const id of IDS) {
      const fr = run('front', id);
      expect(rel(at(fr, 0.15).wristR, at(fr, 0).wristR).fwd, `setter ${id}`).toBeGreaterThan(0.05);
      expect(local(at(fr, 0.15).palmR).fwd, `setter ${id}`).toBeGreaterThan(0.5);
      const bk = run('back', id);
      expect(rel(at(bk, 0.15).wristR, at(bk, 0).wristR).fwd, `setter ${id}`).toBeLessThan(-0.15);
      expect(local(at(bk, 0.15).palmR).fwd, `setter ${id}`).toBeLessThan(0);
      expect(local(at(bk, 0.15).chestUp).fwd, `setter ${id}`).toBeLessThan(-0.3);
    }
  });

  it('the arms let go after the set as after a two-hand one: by 0.6 s both hands are below the head', () => {
    for (const kind of KINDS)
      for (const id of IDS) {
        const f = at(run(kind, id), 0.6);
        expect(f.wristR.y, `${kind} set, setter ${id}`).toBeLessThan(f.head.y);
        expect(f.wristL.y, `${kind} set, setter ${id}`).toBeLessThan(f.head.y);
      }
  });

  it('one that ends up played with both hands: the arm that was out for balance comes in as an arm does, not in a frame', () => {
    for (const id of IDS) {
      const { frames } = runSet({ out: OUT.quick, oneHand: 'front', both: true, id });
      for (let i = 1; i < frames.length; i++)
        expect(frames[i].wristL.distanceTo(frames[i - 1].wristL) / (frames[i].t - frames[i - 1].t), `setter ${id}`).toBeLessThan(20);
      const f = at(frames, 0.1);
      expect(f.wristL.y, `setter ${id}`).toBeGreaterThan(f.shoulderL.y);
    }
  });

  it('one setter draws a one-hand set the same way every time', () => {
    for (const kind of KINDS) expect(run(kind, 5).map((f) => f.pose)).toEqual(run(kind, 5).map((f) => f.pose));
  });
});
