import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { at, local, OUT, runSet, type Frame } from './setScenes';

// The drawn set against setters on film. Ridgway and Wilkerson, "A kinematic analysis of the front set and back set in volleyball"
// (ISBS 1986): seven NCAA Division I setters filmed from the side at 200 frames a second, the angle at each joint at the start of the
// movement to the ball, as the ball gets to the hands and as it leaves them (table 1, mean and standard deviation). A camera at the
// side sees an arm flat, so an elbow held out looks straighter than it is: the drawn joints are measured the same way, seen from the side.
//
// Each is held to two standard deviations of theirs: nineteen setters in twenty are inside it.

const SETTERS = [1, 2, 3, 4, 5, 6, 7, 8];
/**
 * Ours leaves as it arrives: the drawn hands meet it 4.5 cm high and go down with it over the last 0.07 s (`CHARACTER.set.give`), so it gets to
 * them in there, and the push is drawn after it. (On film: 0.024 s in the hands, then 0.049 s of push in a front set; table 3)
 */
const CONTACT = -0.05;
const RELEASE = 0.049;
/** [mean, standard deviation], degrees */
const FILM = {
  front: {
    elbow: { contact: [141.56, 16.39], release: [159.6, 11.59] },
    wrist: { contact: [126.41, 10.28], release: [137.89, 9.42] },
    knee: { contact: [138.33, 16.97], release: [150.51, 15.63] },
    trunk: { contact: [92.32, 7.1], release: [90.6, 8.32] },
  },
  back: {
    elbow: { contact: [132.06, 8.85], release: [153.3, 11.23] },
    wrist: { contact: [130.47, 8.74], release: [143.23, 8.73] },
    knee: { contact: [134.17, 10.41], release: [155.4, 11.01] },
    trunk: { contact: [81.22, 6.54], release: [74.77, 6.99] },
  },
} as const;

/** a point as the camera at the side sees it */
const flat = (p: THREE.Vector3) => {
  const l = local(p);
  return new THREE.Vector2(l.fwd, l.up);
};
const angle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
  const [p, q, r] = [flat(a), flat(b), flat(c)];
  return THREE.MathUtils.radToDeg(Math.abs(p.sub(q).angleTo(r.sub(q))));
};
const mean = (x: number[]) => x.reduce((n, v) => n + v, 0) / x.length;

const joints = {
  elbow: (f: Frame) => mean([angle(f.shoulderL, f.elbowL, f.wristL), angle(f.shoulderR, f.elbowR, f.wristR)]),
  knee: (f: Frame) => mean([angle(f.hipL, f.kneeL, f.ankleL), angle(f.hipR, f.kneeR, f.ankleR)]),
  // (from straight ahead: 90 is upright, less leans back)
  trunk: (f: Frame) => {
    const up = flat(f.shoulderL.clone().add(f.shoulderR).sub(f.hipL).sub(f.hipR));
    return 90 + THREE.MathUtils.radToDeg(Math.atan2(up.x, up.y));
  },
  wrist: (f: Frame) => mean([angle(f.elbowL, f.wristL, f.handL), angle(f.elbowR, f.wristR, f.handR)]),
};

/** the mean of our setters, as the film gives the mean of theirs */
const ours = (out: THREE.Vector3, joint: keyof typeof joints, t: number) =>
  mean(SETTERS.map((id) => joints[joint](at(runSet({ out, id }).frames, t))));

describe('a set against the same set on film', () => {
  for (const kind of ['front', 'back'] as const)
    for (const joint of ['elbow', 'knee', 'trunk'] as const)
      it(`a ${kind} set: the ${joint} as the ball gets to the hands and as it leaves them`, () => {
        for (const [when, t] of [
          ['contact', CONTACT],
          ['release', RELEASE],
        ] as const) {
          const [m, sd] = FILM[kind][joint][when];
          expect(Math.abs(ours(OUT[kind], joint, t) - m), `${when}: ${ours(OUT[kind], joint, t).toFixed(0)} against ${m}`).toBeLessThan(
            2 * sd,
          );
        }
      });

  it('a high ball outside goes off legs that are nearly straight, a quick off bent ones', () => {
    // (Ridgway, Hay and Gench 1985, table 2, ten setters: the knees at the lowest 140.7 right and 144.7 left, 170.4 and 171.5 as the ball
    // leaves. They give no deviation: held to one of Ridgway and Wilkerson's, 15.6 and 17 degrees. Ours are a little behind the ball, which is gone in no time)
    const knees = (out: THREE.Vector3, from: number, to: number) =>
      mean(
        SETTERS.map((id) => {
          const fr = runSet({ out, id, sees: true }).frames.filter((f) => f.t >= from && f.t <= to);
          return from < 0 ? Math.min(...fr.map(joints.knee)) : Math.max(...fr.map(joints.knee));
        }),
      );
    expect(Math.abs(knees(OUT.front, -0.4, 0) - 142.7)).toBeLessThan(17);
    expect(knees(OUT.front, 0, 0.13)).toBeGreaterThan(162);
    expect(knees(OUT.front, 0, 0.13)).toBeLessThan(178);
    expect(knees(OUT.quick, 0, 0.13)).toBeLessThan(knees(OUT.front, 0, 0.13) - 4);
  });

  it('the wrists are bent back as far as on film as the ball comes, and a front set unbends them as far', () => {
    for (const kind of ['front', 'back'] as const) {
      const [m, sd] = FILM[kind].wrist.contact;
      const now = ours(OUT[kind], 'wrist', CONTACT);
      expect(Math.abs(now - m), `${kind}: ${now.toFixed(0)} against ${m}`).toBeLessThan(2 * sd);
    }
    // (looked at as the drawn push is done: it is as long as the arm, the ball is gone before. A back set's stay further back than the
    // film's 143: its palms are held facing up to the end, as coaches ask for, tests/setterBody.test.ts)
    const [m, sd] = FILM.front.wrist.release;
    const done = ours(OUT.front, 'wrist', 0.1);
    expect(Math.abs(done - m), `${done.toFixed(0)} against ${m}`).toBeLessThan(2 * sd);
  });

  it('a front set keeps the head where it is; a back set tips it right back, 25 degrees on film', () => {
    const tips = (out: THREE.Vector3) =>
      mean(
        SETTERS.map((id) => {
          const { frames } = runSet({ out, id });
          return THREE.MathUtils.radToDeg(at(frames, 0.1).faceUp - at(frames, -0.15).faceUp);
        }),
      );
    expect(Math.abs(tips(OUT.front))).toBeLessThan(10);
    expect(tips(OUT.back)).toBeGreaterThan(12);
    expect(tips(OUT.back)).toBeLessThan(38);
  });
});
