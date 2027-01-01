import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BALL } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { CURL, DIGITS, FINGER_END, FINGER_JOINT, FINGERS } from '../src/character/hand';
import { BONE_ORDER } from '../src/character/rig';
import { at, OUT, runSet } from './setScenes';

// The hands' own anatomy, and what they do on a ball. A finger bends at three joints, its end joint about 0.7 of what its middle one
// does (the same tendons move both); a setter's ball lies on the pads of all ten fingers, none of them in it, and the palm is off it.

const SETTERS = [1, 2, 3, 4, 5, 6, 7, 8];
/** how far (rad) the joint at bone `b` is bent */
const bend = (v: AthleteView, b: string) => 2 * Math.acos(Math.min(1, Math.abs(v.rig.bones[b as 'handL'].quaternion.w)));

describe('the hand', () => {
  it('each finger has three joints, its bones as long as a real one: 0.48, 0.29 and 0.23 of it', () => {
    for (const d of DIGITS) for (const s of ['L', 'R']) for (const j of ['', 'Tip', 'End']) expect(BONE_ORDER).toContain(`${d}${j}${s}`);
    expect(FINGER_JOINT).toBeCloseTo(0.48, 1);
    expect(FINGER_END - FINGER_JOINT).toBeCloseTo(0.285, 1);
  });

  it('the end joint goes with the middle one, about 0.7 of its bend', () => {
    expect(CURL.end / CURL.middle).toBeGreaterThan(0.6);
    expect(CURL.end / CURL.middle).toBeLessThan(0.78);
    // (at rest, before a set)
    const { v } = runSet({ out: OUT.front, after: 1.4 });
    for (const f of FINGERS) expect(bend(v, `${f.name}EndR`) / bend(v, `${f.name}TipR`)).toBeCloseTo(CURL.end / CURL.middle, 1);
  });

  it('hanging loose, each finger is a little more curled than the one before it, from the index to the little one', () => {
    const { v } = runSet({ out: OUT.front, after: 1.4 });
    const curls = FINGERS.map((f) => bend(v, `${f.name}TipR`));
    for (let i = 1; i < curls.length; i++) expect(curls[i]).toBeGreaterThan(curls[i - 1]);
  });
});

describe('the fingers on a set', () => {
  /** a finger tapers to this share of its thickness at the very tip (sculpt.ts) */
  const TIP = 0.4;
  /** how far (m) the skin of each fingertip is off the ball (< 0: in it), for the ten of them */
  function pads(id: number, out: THREE.Vector3, absorb: boolean) {
    const H = 1.9;
    const { frames } = runSet({ out, id, absorb });
    const f = at(frames, absorb ? -0.05 : 0);
    const off: Record<string, number> = {};
    for (const s of ['L', 'R'] as const) {
      const tips = f[`tips${s}`];
      for (const fi of FINGERS) off[`${fi.name}${s}`] = tips[fi.name].distanceTo(f.ball) - BALL.radius - fi.r * H * TIP;
    }
    return off;
  }

  it('every finger has found the ball: all eight pads lie on it, within a few millimetres, and none goes into it', () => {
    for (const absorb of [true, false])
      for (const id of SETTERS) {
        const off = pads(id, OUT.front, absorb);
        for (const [name, gap] of Object.entries(off)) {
          // (measured at the very tip, a little past the pad: it may stand off the ball's curve, or press a hair into it)
          expect(gap, `${name}, setter ${id}`).toBeLessThan(0.015);
          expect(gap, `${name}, setter ${id}`).toBeGreaterThan(-0.004);
        }
      }
  });
});
