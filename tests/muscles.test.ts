import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHARACTER } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { flexMuscles, muscle, MUSCLES, stepShake } from '../src/character/muscles';
import { Athlete } from '../src/game/athlete';

// What moves under the skin: a muscle stands out as it shortens, and a landing shakes the soft parts of the legs for a moment.

const bones = () => new AthleteView(new Athlete('S', 1), makeKit(0, false, 1)).rig.bones;

describe('the muscles under the skin', () => {
  it('the biceps stands out as the elbow folds and the triceps as it straightens overhead; each arm has its own', () => {
    const B = bones();
    const out = new Float32Array(2 * MUSCLES.length);
    B.upperArmL.quaternion.setFromEuler(new THREE.Euler(2.6, 0, 0));
    B.lowerArmL.quaternion.setFromEuler(new THREE.Euler(2, 0, 0));
    B.upperArmR.quaternion.setFromEuler(new THREE.Euler(2.6, 0, 0));
    flexMuscles(B, 0, out);
    expect(out[muscle('biceps', -1)]).toBeGreaterThan(0.9);
    expect(out[muscle('triceps', -1)]).toBeLessThan(0.1);
    expect(out[muscle('biceps', 1)]).toBeLessThan(0.1);
    expect(out[muscle('triceps', 1)]).toBeGreaterThan(0.9);
  });

  it('a landing shakes the legs for less than half a second, the same at any frame rate; standing, nothing moves', () => {
    const run = (hz: number, stop: number) => {
      const k = { x: 0, v: 0 };
      stepShake(k, stop, 1 / hz);
      const xs = [k.x];
      for (let t = 1 / hz; t < 0.5; t += 1 / hz) {
        stepShake(k, 0, 1 / hz);
        xs.push(k.x);
      }
      return xs;
    };
    const hard = run(120, 3);
    expect(Math.max(...hard)).toBeGreaterThan(0.2);
    expect(Math.min(...hard)).toBeLessThan(-0.05);
    expect(Math.max(...hard.slice(-12).map(Math.abs))).toBeLessThan(0.03);
    // (at 0.1 s, at 60 and at 240 pictures a second)
    expect(run(60, 3)[5]).toBeCloseTo(run(240, 3)[23], 1);
    expect(Math.max(...run(120, 0).map(Math.abs))).toBe(0);
  });

  it('only bare skin over a muscle moves, by a few millimetres at most', () => {
    const v = new AthleteView(new Athlete('S', 1), makeKit(0, false, 1));
    const flex = v.rig.mesh.geometry.getAttribute('aFlex');
    let some = 0;
    for (let i = 0; i < flex.count; i++) {
      expect(flex.getX(i)).toBeLessThan(2 * MUSCLES.length);
      expect(flex.getY(i)).toBeGreaterThanOrEqual(0);
      expect(flex.getY(i)).toBeLessThan(0.0045 * v.athlete.height);
      if (flex.getY(i) > 0) some++;
    }
    expect(some).toBeGreaterThan(40);
    expect(some / flex.count).toBeLessThan(0.1);
    expect(Object.keys(CHARACTER.muscle.out)).toEqual([...MUSCLES]);
  });
});
