import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NET_STEPS, PLAYER, SIM } from '../src/config';
import { moveTo } from '../src/ai/brain';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';

// A middle's swing block out of the sideways approach (issue #208), as the real court has it:
//
// - On the run the arms pump as a runner's do, the elbows bent, each hand swinging forward and back
//   along the net with the opposite leg (Pinto et al. 2019: the approach is a run with the shoulders
//   perpendicular to the net).
// - The plant is a step: the lead foot lands braking, the trail foot closes beside it, and the body
//   comes over the feet to take off from both, a stance apart. The planted feet do not slide.
// - The arms swing down and back as the feet plant and come forward and up in front of the body
//   through the take-off, as an attacker's do (Ficklin et al. 2014: the swing block's arm swing "as
//   an attacker's"). They pass in front of the face, never out to the side with the elbows bent
//   (that is the chicken wing, another block) and never behind the head.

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

/** the body's left-to-right axis (the shoulders) and the way the chest faces, level */
function chest(f: Frame): { side: THREE.Vector3; fwd: THREE.Vector3 } {
  const side = f.shoulder[1].clone().sub(f.shoulder[0]).setY(0).normalize();
  const fwd = new THREE.Vector3(0, 1, 0).cross(side).normalize();
  return { side, fwd };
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

  it('on the run the arms pump as a runner’s: the elbows bent, each hand swinging forward and back along the net', () => {
    const r = swingBlock();
    const run = r.frames.filter((f) => f.state === 'ground' && f.stepping === 'approach');
    expect(run.length).toBeGreaterThan(10);
    const d = r.v.rig.dims;
    const arm = d.upperArm + d.foreArm;
    for (const i of [0, 1]) {
      const along = run.map((f) => f.hand[i].x - f.hips.x);
      expect(Math.max(...along) - Math.min(...along)).toBeGreaterThan(0.3);
      const reach = run.reduce((s, f) => s + f.hand[i].distanceTo(f.shoulder[i]), 0) / run.length;
      expect(reach).toBeLessThan(0.85 * arm);
    }
  });

  it('the arms swing down and back as the feet plant: both hands behind the body', () => {
    const r = swingBlock();
    const load = r.frames.filter((f) => f.state === 'load');
    const back = load.filter((f) => {
      const { fwd } = chest(f);
      return f.hand.every((h, i) => h.clone().sub(f.hips).dot(fwd) < -0.08 && h.y < f.shoulder[i].y - 0.2);
    });
    expect(back.length).toBeGreaterThanOrEqual(2);
  });

  // A men's swing block swings the arms back as far as an attacker's approach does, near level
  // behind the body (the owner, who plays, PR 212: "the swing blocking should be more pronounced as
  // it is in men's volleyball"; by eye from slow-motion video of men's swing blocks): not a short
  // drop of the hands beside the hips.
  it('at the bottom of the swing the arms are well back, as an attacker’s: more than 70° behind the vertical', () => {
    const r = swingBlock();
    let most = 0;
    for (const f of r.frames.filter((f) => f.state === 'load')) {
      const { fwd } = chest(f);
      for (const i of [0, 1]) {
        const d = f.hand[i].clone().sub(f.shoulder[i]);
        most = Math.max(most, Math.atan2(-d.dot(fwd), -d.y));
      }
    }
    expect(most).toBeGreaterThan((70 * Math.PI) / 180);
  });

  it('they swing through close to the body, never out to the side with the elbows bent like wings', () => {
    for (const onLift of [false, true]) {
      const r = swingBlock(onLift);
      // from the plant until the hands are over the head
      for (const f of r.frames.filter((f) => f.t >= r.pressT && (f.state === 'load' || f.state === 'air'))) {
        if (f.hand.every((h) => h.y > f.head.y)) break;
        const { side } = chest(f);
        for (const i of [0, 1]) {
          const out = f.elbow[i].clone().sub(f.shoulder[i]).dot(side) * (i === 0 ? -1 : 1);
          expect(out).toBeLessThan(0.1);
        }
      }
    }
  });

  it('coming up they pass in front of the face, not behind the head, and are over it soon after take-off', () => {
    const r = swingBlock();
    let passed = 0;
    for (const f of r.frames.filter((f) => f.t >= r.pressT)) {
      const { fwd } = chest(f);
      for (const i of [0, 1]) {
        const h = f.hand[i];
        if (h.y > f.shoulder[i].y && h.y < f.head.y + 0.1) {
          passed++;
          expect(h.clone().sub(f.head).dot(fwd)).toBeGreaterThan(0.05);
        }
      }
    }
    expect(passed).toBeGreaterThan(0);
    const up = r.frames.find((f) => f.t >= r.takeoffT + NET_STEPS.arms.swing.up + 0.05)!;
    for (const i of [0, 1]) expect(up.hand[i].y).toBeGreaterThan(up.head.y);
  });
});
