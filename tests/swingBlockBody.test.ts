import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NET_STEPS, PLAYER, SIM } from '../src/config';
import { moveTo } from '../src/ai/brain';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';

// A middle's swing block out of the sideways approach (issue #208), as the real court has it:
//
// - The plant is a step: the lead foot lands braking, the trail foot closes beside it, and the body
//   comes over the feet to take off from both, a stance apart. The planted feet do not slide.

const DT = 1 / SIM.hz;
const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

interface Frame {
  t: number;
  state: Athlete['state'];
  stepping: string;
  onFeet: boolean;
  x: number;
  l: number;
  r: number;
  hips: THREE.Vector3;
  head: THREE.Vector3;
  shoulder: [THREE.Vector3, THREE.Vector3];
  elbow: [THREE.Vector3, THREE.Vector3];
  hand: [THREE.Vector3, THREE.Vector3];
}

/**
 * A middle (home side, facing -z) runs the sideways approach 3 m along the net toward -x with a swing
 * block's arms, and plants: as its feet get to where the brake stops it on the spot, or (`onLift`) as
 * its trail foot lifts to cross over near the spot. As a brain does, it asks for its footwork only
 * until it presses. Every step is drawn.
 */
function swingBlock(onLift = false) {
  const a = new Athlete('MB', 1);
  a.place(0, 0.45, 0);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const B = v.rig.bones;
  const frames: Frame[] = [];
  let pressT = -1;
  let takeoffT = -1;
  const to = -3;
  for (let t = 0; t < 3; t += DT) {
    if (pressT < 0) {
      a.cmd.netSteps = 'approach';
      a.cmd.blockArms = 'swing';
      moveTo(a, to, 0.45, { face: 0, arrive: Math.max(0.3, (a.speed * a.speed) / 40) });
      const left = Math.abs(to - a.pos.x);
      const f = a.netFeet;
      const stopIn = (a.speed * a.speed) / (2 * PLAYER.plantBrake);
      const press = onLift ? left < 1.2 && f.crossing && f.u < 0.1 : left < Math.max(0.08, stopIn);
      if (press && a.canJump() && a.jumpPress()) {
        a.jumpRelease();
        a.startAction('block', t);
        a.airIntent = 'block';
        pressT = t;
      }
    } else a.cmd.netSteps = null;
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
    if (a.state === 'air' && takeoffT < 0) takeoffT = t;
    frames.push({
      t,
      state: a.state,
      stepping: a.netFeet.stepping,
      onFeet: a.netFeet.on,
      x: a.pos.x,
      l: a.netFeet.l,
      r: a.netFeet.r,
      hips: world(B.hips),
      head: world(B.head),
      shoulder: [world(B.upperArmL), world(B.upperArmR)],
      elbow: [world(B.lowerArmL), world(B.lowerArmR)],
      hand: [world(B.handL), world(B.handR)],
    });
    if (takeoffT >= 0 && t > takeoffT + 0.3) break;
  }
  return { a, v, frames, pressT, takeoffT };
}

describe('a middle’s swing block out of the sideways approach, as the body shows it', () => {
  it('pressed as its trail foot lifts to cross, plants with it: the trail foot closes beside the lead, a stance apart at take-off', () => {
    const r = swingBlock(true);
    expect(r.pressT).toBeGreaterThan(0);
    expect(r.takeoffT).toBeGreaterThan(r.pressT);
    const atTake = r.frames.find((f) => f.t >= r.takeoffT - 1e-9)!;
    const before = r.frames.filter((f) => f.t < r.takeoffT && f.state === 'load');
    const last = before[before.length - 1];
    const stance = 2 * NET_STEPS.stance * r.a.height;
    // the feet the simulation has under the body through the plant, not frozen where the run left them
    expect(before.every((f) => f.onFeet)).toBe(true);
    expect(Math.abs(last.r - last.l - stance)).toBeLessThan(0.06);
    // and the body takes off between them
    expect(atTake.x).toBeGreaterThan(Math.min(last.l, last.r));
    expect(atTake.x).toBeLessThan(Math.max(last.l, last.r));
  });

  it('the planted feet stay where they land: the lead foot is down by the shortest plant, and the body brakes over the feet', () => {
    for (const onLift of [false, true]) {
      const r = swingBlock(onLift);
      const load = r.frames.filter((f) => f.state === 'load');
      // the body still travels in the plant...
      expect(Math.abs(load[load.length - 1].x - load[0].x)).toBeGreaterThan(0.15);
      // ...the lead foot (toward -x: the left, facing -z) only until it is down, then not at all
      const down = load.filter((f) => f.t - load[0].t >= PLAYER.loadMin - 1e-9);
      expect(down.length).toBeGreaterThan(1);
      expect(Math.abs(down[down.length - 1].l - down[0].l)).toBeLessThan(0.005);
      // and leaves the floor from between them, the trail foot a stance from the lead
      const last = load[load.length - 1];
      const atTake = r.frames.find((f) => f.t >= r.takeoffT - 1e-9)!;
      expect(atTake.x).toBeGreaterThan(last.l);
      expect(atTake.x).toBeLessThan(last.r);
      expect(Math.abs(last.r - last.l - 2 * NET_STEPS.stance * r.a.height)).toBeLessThan(0.06);
    }
  });
});
