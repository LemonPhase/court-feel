import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BALL } from '../src/config';
import { at, elbowAngle, local, OUT, runSet, type Frame } from './setScenes';

// A set is one movement. What film shows, and what was drawn instead: the hands snapped up into a window at 6 to 8 m/s, stood
// still for a fifth of a second, went down, were shoved after a ball that had already left, stood still again and dropped at 8 m/s.
//
// - Ridgway and Wilkerson 1986 (seven Division I setters, 200 frames a second): "both elbows and knees began movement almost from the
//   start"; the elbows open from 101 degrees to 142 before the ball is there, and on to 160 as it leaves.
// - Ridgway, Hay and Gench 1985 (ten of them): the hands rise at 2 m/s as the ball gets to them, 3.5 as it turns and 7.1 as it leaves.
// - Maessen and Holt 1986 (a national-team setter): the ball pushes the wrists back, and the joints go in "an overlapping type of sequence".
// - A coach's 26 sets in a row on film (City of Fayetteville, "Volleyball Drills"; its pose estimated at 30 frames a second): as the arms
//   open the elbows come in and the hands go apart; then the elbows fold at once, and the hands come down at 1.5 to 2.5 m/s.

const SETTERS = [1, 2, 3, 4, 5, 6, 7, 8];
type Side = 'L' | 'R';
const mid = (f: Frame) => f.wristL.clone().add(f.wristR).multiplyScalar(0.5);
const elbow = (f: Frame) => (elbowAngle(f.shoulderL, f.elbowL, f.wristL) + elbowAngle(f.shoulderR, f.elbowR, f.wristR)) / 2;
const between = (frames: Frame[], a: number, b: number) => frames.filter((f) => f.t >= a && f.t <= b);
/** how fast (m/s) `of` changes at `t`, over 15 ms about it */
const rate = (frames: Frame[], t: number, of: (f: Frame) => number) => {
  const [a, b] = [at(frames, t - 0.0075), at(frames, t + 0.0075)];
  return (of(b) - of(a)) / (b.t - a.t);
};
const up = (f: Frame) => mid(f).y;
const sets = (out: THREE.Vector3, more: object = {}) => SETTERS.map((id) => runSet({ out, id, sees: true, after: 1, ...more }).frames);

describe('a set is one movement', () => {
  it('the hands are on their way up all the while the ball comes down: they never stand and wait for it, and never snap up', () => {
    for (const frames of sets(OUT.front)) {
      for (let t = -0.3; t <= -0.08; t += 0.02) expect(rate(frames, t, up), `t ${t.toFixed(2)}`).toBeGreaterThan(0.5);
      for (let t = -0.45; t <= 0; t += 0.01) expect(rate(frames, t, up), `t ${t.toFixed(2)}`).toBeLessThan(5);
    }
  });

  it('the elbows open on the way to the ball, and go on through it', () => {
    for (const frames of sets(OUT.front)) {
      expect(elbow(at(frames, -0.07))).toBeGreaterThan(elbow(at(frames, -0.3)) + 0.25);
      expect(elbow(at(frames, 0.05))).toBeGreaterThan(elbow(at(frames, -0.07)) + 0.2);
    }
  });

  it('the ball pushes the hands back a little, and they are on their way up again as it turns', () => {
    for (const frames of sets(OUT.front)) {
      expect(Math.min(...between(frames, -0.06, 0).map(up))).toBeLessThan(up(at(frames, -0.055)) - 0.01);
      expect(rate(frames, 0.004, up)).toBeGreaterThan(0.8);
    }
  });

  it('the hands go with the ball: the fingers are on it until it is pushed out, and the hands are fastest then', () => {
    for (const out of [OUT.front, OUT.back])
      for (const frames of sets(out)) {
        for (const f of between(frames, 0, 0.025)) {
          // (the nearest fingertip of each hand; one hand may be a hair behind the other)
          const gap = (side: Side) => Math.min(...Object.values(f[`tips${side}`]).map((p) => p.distanceTo(f.ball))) - BALL.radius;
          // (a back set's hands have to turn right over after it)
          expect((gap('L') + gap('R')) / 2, `t ${f.t.toFixed(3)}`).toBeLessThan(out === OUT.back ? 0.07 : 0.045);
        }
        const speed = (t: number) => mid(at(frames, t + 0.005)).distanceTo(mid(at(frames, t - 0.005))) / 0.01;
        const fastest = Array.from({ length: 30 }, (_, i) => i * 0.005).reduce((b, t) => (speed(t) > speed(b) ? t : b));
        // (the ball is 0.049 s in the push on film for a front set, 0.061 for a back set)
        expect(fastest).toBeGreaterThan(0.015);
        expect(fastest).toBeLessThan(0.065);
        expect(speed(fastest)).toBeGreaterThan(3.5);
      }
  });

  it('elbows, then wrists: the arm opens first, and the hand is last to go over after the ball', () => {
    const cocked = (f: Frame) =>
      (f.wristL.clone().sub(f.elbowL).angleTo(f.handL.clone().sub(f.wristL)) +
        f.wristR.clone().sub(f.elbowR).angleTo(f.handR.clone().sub(f.wristR))) /
      2;
    /** when half of what a joint does in the push is done */
    const half = (frames: Frame[], of: (f: Frame) => number) => {
      const push = between(frames, 0, 0.16);
      const [from, to] = [of(push[0]), push.map(of).reduce((b, v) => (Math.abs(v - of(push[0])) > Math.abs(b - of(push[0])) ? v : b))];
      return push.find((f) => Math.abs(of(f) - from) >= Math.abs(to - from) / 2)!.t;
    };
    for (const frames of sets(OUT.front)) expect(half(frames, cocked)).toBeGreaterThan(half(frames, elbow) + 0.005);
  });

  it('as the arms open the elbows come in and the hands go apart', () => {
    for (const frames of sets(OUT.front)) {
      const [a, b] = [at(frames, 0), at(frames, 0.1)];
      expect(b.elbowL.distanceTo(b.elbowR)).toBeLessThan(a.elbowL.distanceTo(a.elbowR) - 0.05);
      expect(b.wristL.distanceTo(b.wristR)).toBeGreaterThan(a.wristL.distanceTo(a.wristR) + 0.05);
    }
  });

  it('then the arms come down as arms do, the elbows folding first: not held, and not dropped', () => {
    for (const out of [OUT.front, OUT.back, OUT.quick])
      for (const frames of sets(out)) {
        const top = between(frames, 0, 0.3).reduce((b, f) => (up(f) > up(b) ? f : b));
        for (const f of between(frames, 0.1, 0.9)) expect(rate(frames, f.t, up), `t ${f.t.toFixed(2)}`).toBeGreaterThan(-4);
        const after = at(frames, top.t + 0.24);
        // (150 degrees at the top, 117 after 0.2 s, 100 after 0.27: the coach's sets, in the same 3D angle)
        expect(elbow(after)).toBeLessThan(elbow(top) - 0.3);
        // and never pinched shut on the way
        for (const f of between(frames, 0.1, 0.6)) expect(elbow(f)).toBeGreaterThan(1.1);
      }
  });

  it('the body goes through the ball: the hips come up and forward with a front set', () => {
    for (const frames of sets(OUT.front)) {
      const [a, b] = [at(frames, -0.16), at(frames, 0.1)];
      expect(b.hips.y - a.hips.y).toBeGreaterThan(0.06);
      expect(local(b.hips.clone().sub(a.hips)).fwd).toBeGreaterThan(0.03);
    }
  });

  it('a jump setter lands as anybody does: the knees give, and the hands go on down with the body', () => {
    for (const out of [OUT.front, OUT.back, OUT.quick])
      for (const frames of sets(out, { jump: true })) {
        const floor = Math.min(...frames.slice(0, 60).map((f) => f.ankleL.y));
        // (in the air at the touch, and down again a quarter of a second after it)
        expect(at(frames, 0).ankleL.y).toBeGreaterThan(floor + 0.2);
        const down = frames.find((f) => f.t > 0.1 && f.ankleL.y < floor + 0.03)!;
        // (they never bob up again as the feet land)
        for (const f of between(frames, 0.14, 0.7)) expect(rate(frames, f.t, up), `t ${f.t.toFixed(2)}`).toBeLessThan(0.3);
        // the hips go on down no faster than they were falling, and slow to a stop
        const fell = -rate(frames, down.t - 0.02, (f) => f.hips.y);
        for (const f of between(frames, down.t - 0.02, 0.9))
          expect(-rate(frames, f.t, (x) => x.hips.y), `t ${f.t.toFixed(2)}`).toBeLessThan(fell + 0.5);
        // (standing, the hips are 0.55 of the height up; landed, well under that)
        const low = Math.min(...between(frames, down.t, down.t + 0.25).map((f) => f.hips.y));
        expect(low).toBeLessThan(0.55 * 1.87 - 0.08);
      }
  });

  it('a dump is a set until it goes: both hands are up at the ball, and the one that does not play it comes down after it', () => {
    // ("The setter should hide the tip: going up with two hands and making it appear like they are going to set the ball", Active.com, "Setter
    // dump as offensive threat"; "disguise your intent ... sell the set before finishing", IMG Academy's setter dump drill)
    for (const frames of sets(OUT.dump, { jump: true, oneHand: 'dump', absorb: true })) {
      for (const f of between(frames, -0.14, 0)) {
        // (the left hand dumps, the one away from the net)
        for (const side of ['L', 'R'] as const) expect(f[`wrist${side}`].y, `${side} t ${f.t.toFixed(2)}`).toBeGreaterThan(f.eye.y + 0.1);
        expect(f.wristR.distanceTo(f.ball)).toBeLessThan(0.3);
      }
      const after = at(frames, 0.4);
      expect(after.wristR.y).toBeLessThan(after.shoulderR.y + 0.1);
      for (const f of between(frames, 0, 0.6))
        expect(
          rate(frames, f.t, (x) => x.wristR.y),
          `t ${f.t.toFixed(2)}`,
        ).toBeGreaterThan(-4.5);
    }
  });

  it('it is the same set however many pictures a second it is drawn at', () => {
    for (const fps of [30, 60, 120]) {
      const [slow, fast] = [fps, 240].map((n) => runSet({ out: OUT.front, id: 3, sees: true, fps: n }).frames);
      let drawn = 0;
      for (let i = 1; i < slow.length; i++) {
        // (only as a picture is drawn: between two of them the slow one stands still)
        if (up(slow[i]) === up(slow[i - 1]) || slow[i].t < -0.3) continue;
        drawn++;
        // (the hands at most 7 m/s: this is a hundredth of a second of it, and the body eases by the time that passed, not by the picture)
        expect(mid(slow[i]).distanceTo(mid(fast[i])), `${fps} a second, t ${slow[i].t.toFixed(3)}`).toBeLessThan(0.07);
      }
      expect(drawn).toBeGreaterThan(fps * 0.8);
    }
  });
});
