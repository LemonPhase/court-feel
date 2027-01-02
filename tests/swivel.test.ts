import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHARACTER } from '../src/config';
import { armTwist, handOn, inRange, swivel, type ArmTwist } from '../src/character/swivel';
import { at, OUT, runSet } from './setScenes';
import { AthleteView } from '../src/character/athleteView';

// An arm is a shoulder, a hinge and a forearm that turns. What its joints do is on record: a forearm turns from 80 to 104 degrees palm
// up to 75 to 85 palm down (goniometry of healthy adults, PMC6555111), a wrist bends back 66 to 70 and to the sides 26 to 29 and 39
// (PMC6535937), some more with a ball pushing it. A setter was drawn with a forearm turned 174 degrees on a back set.

const deg = THREE.MathUtils.radToDeg;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();

describe('the joints of an arm', () => {
  it('reads how a hand sits on its forearm, and puts it back there, on either side', () => {
    for (const s of [-1, 1]) {
      const [u, pole] = [V(0.3 * s, 0.4, -1), V(s, -0.6, 0.2)];
      pole.addScaledVector(u, -pole.dot(u)).normalize();
      // (folded 70 degrees at the elbow, in the plane it points in)
      const f = u.clone().multiplyScalar(Math.cos(1.2)).addScaledVector(pole, -Math.sin(1.2));
      for (const want of [
        { turn: 0.4, back: 1.1, side: -0.2 },
        { turn: -1.3, back: 0.2, side: 0.5 },
        { turn: 1, back: -0.6, side: 0 },
      ]) {
        const [fore, palm] = [new THREE.Vector3(), new THREE.Vector3()];
        handOn(s, u, f, pole, want, fore, palm);
        const got = armTwist(s, u, f, pole, fore, palm, {} as ArmTwist);
        for (const k of ['turn', 'back', 'side'] as const) expect(got[k], `${s} ${k}`).toBeCloseTo(want[k], 5);
      }
    }
  });

  it('a hand hanging with the thumb ahead is half way between palm up and palm down; the palm turned back is palm down', () => {
    for (const s of [-1, 1]) {
      const down = V(0, -1, 0);
      const back = V(0, 0, 1);
      const t = armTwist(s, down, down, back, down, V(-s, 0, 0), {} as ArmTwist);
      expect(Math.abs(t.turn) + Math.abs(t.back) + Math.abs(t.side)).toBeLessThan(1e-6);
      expect(deg(armTwist(s, down, down, back, down, back, {} as ArmTwist).turn)).toBeCloseTo(90, 4);
    }
  });

  it('the elbow goes round to where the forearm can have the hand as it is asked to', () => {
    const [shoulder, wrist] = [new THREE.Vector3(), new THREE.Vector3(0.1, 0.5, -0.2)];
    // a palm turned out away from the head, the fingers up, the elbow asked out to the side: past all the way palm down
    const [fore, palm] = [V(0, 1, 0), V(0.9, 0, 0.5)];
    palm.addScaledVector(fore, -palm.dot(fore)).normalize();
    const pole = V(1, -0.2, -0.6);
    const off = swivel(1, shoulder, wrist, 0.35, 0.27, pole, fore, palm, 0);
    expect(Math.abs(off)).toBeLessThanOrEqual(CHARACTER.armRange.most);
    expect(Math.abs(off)).toBeGreaterThan(0.05);
  });
});

describe('a setter sets with human arms', () => {
  it('no forearm turns further than one does, no wrist bends further, and none goes round the wrong way', () => {
    const R = CHARACTER.armRange;
    const rows: ArmTwist[][] = [];
    const draw = AthleteView.prototype.update;
    AthleteView.prototype.update = function (dt, t) {
      draw.call(this, dt, t);
      const B = this.rig.bones;
      const way = (a: THREE.Object3D, b: THREE.Object3D) =>
        b.getWorldPosition(new THREE.Vector3()).sub(a.getWorldPosition(new THREE.Vector3())).normalize();
      rows.push(
        (['L', 'R'] as const).map((L) => {
          const q = B[`hand${L}`].getWorldQuaternion(new THREE.Quaternion());
          const s = L === 'L' ? -1 : 1;
          const back = new THREE.Vector3(0, 0, 1).applyQuaternion(B[`upperArm${L}`].getWorldQuaternion(new THREE.Quaternion()));
          return armTwist(
            s,
            way(B[`upperArm${L}`], B[`lowerArm${L}`]),
            way(B[`lowerArm${L}`], B[`hand${L}`]),
            back,
            new THREE.Vector3(0, -1, 0).applyQuaternion(q),
            new THREE.Vector3(-s, 0, 0).applyQuaternion(q),
            {} as ArmTwist,
          );
        }),
      );
    };
    try {
      for (const kind of ['front', 'back', 'quick', 'bic', 'd'] as const)
        for (const id of [1, 2, 3, 4, 5]) {
          rows.length = 0;
          const { frames } = runSet({ out: OUT[kind], id, sees: true });
          const first = rows.length - frames.length;
          for (const f of frames) {
            if (f.t < -0.28 || f.t > 0.4) continue;
            const now = rows[first + frames.indexOf(f)];
            const before = rows[first + frames.indexOf(f) - 1];
            now.forEach((t, i) => {
              const what = `${kind} ${id} ${'LR'[i]} t ${f.t.toFixed(3)}: ${deg(t.turn).toFixed()} ${deg(t.back).toFixed()} ${deg(t.side).toFixed()}`;
              // (5 degrees of give in a joint with a ball in the hand)
              expect(t.turn, what).toBeGreaterThan(R.turn[0] - 0.09);
              expect(t.turn, what).toBeLessThan(R.turn[1] + 0.09);
              expect(t.back, what).toBeLessThan(1.5);
              expect(t.side, what).toBeGreaterThan(R.side[0] - 0.09);
              expect(t.side, what).toBeLessThan(R.side[1] + 0.09);
              expect(Math.abs(t.turn - before[i].turn), what).toBeLessThan(0.35);
            });
          }
          expect(at(frames, 0)).toBeDefined();
        }
    } finally {
      AthleteView.prototype.update = draw;
    }
  });

  it('a joint is brought back into its range the shorter way round', () => {
    expect(inRange({ turn: -2.5, back: 2, side: -1 })).toEqual({
      turn: CHARACTER.armRange.turn[0],
      back: CHARACTER.armRange.back[1],
      side: CHARACTER.armRange.side[0],
    });
  });
});

describe('an elbow is a hinge', () => {
  it('the arm folds about one axis of both bones, its point behind it; the forearm turns from nothing at the elbow to all of it at the wrist', () => {
    const { v } = runSet({ out: OUT.back, id: 2, sees: true, after: 0.12 });
    const B = v.rig.bones;
    for (const s of ['L', 'R'] as const) {
      const fold = B[`lowerArm${s}`].quaternion;
      // (a turn about x alone)
      expect(Math.abs(fold.y) + Math.abs(fold.z)).toBeLessThan(1e-4);
      // and the way it folds is forward, the point of the elbow behind: no arm is bent backwards
      expect(2 * Math.atan2(fold.x, fold.w)).toBeGreaterThan(-0.02);
      const half = B[`cross${s}`].quaternion;
      const all = B[`radius${s}`].quaternion;
      expect(Math.atan2(half.y, half.w) * 2).toBeCloseTo(Math.atan2(all.y, all.w), 5);
    }
  });
});
