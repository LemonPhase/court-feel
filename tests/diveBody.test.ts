import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PLAYER, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { Athlete } from '../src/game/athlete';

// A dive and the get-up after it, as the body shows them (src/character/diveMotion.ts).

const DT = 1 / SIM.hz;
const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** run at `speed`, dive, play the ball `touch` s later (never when not given), and get up */
function dive(speed: number, touch = Infinity, yaw = 0) {
  const a = new Athlete('L', 1);
  a.place(0, 7, yaw);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const B = v.rig.bones;
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  let t = 0;
  const step = () => {
    t += DT;
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
  };
  const go = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  for (let i = 0; i < 40; i++) {
    Object.assign(a.cmd, { moveX: go.x, moveZ: go.z, faceYaw: yaw });
    step();
  }
  Object.assign(a.cmd, { moveX: 0, moveZ: 0, faceYaw: null });
  a.vel.set(go.x * speed, 0, go.z * speed);
  a.dive(yaw);
  const act = a.startAction('pass', t);
  const t0 = t;
  const frames = [];
  while (a.state === 'dive') {
    if (!act.resolved && t - t0 >= touch) {
      act.resolved = true;
      act.contactT = t;
      act.contactPoint.set(a.pos.x + go.x, 0.25, a.pos.z + go.z);
    }
    if (a.action && a.stateT > a.diveUpT - PLAYER.diveGetUp) a.endAction();
    step();
    const hips = world(B.hips);
    frames.push({
      t: t - t0,
      /** before the end of the dive (s) */
      left: a.diveUpT - a.stateT,
      hips,
      chest: world(B.chest),
      thighs: [world(B.thighL), world(B.thighR)],
      knees: [world(B.shinL), world(B.shinR)],
      feet: [world(B.footL), world(B.footR)],
      wrists: [world(B.handL), world(B.handR)],
      /** how far each knee is out to its own side of its hip joint */
      out: [-world(B.shinL).sub(world(B.thighL)).dot(right), world(B.shinR).sub(world(B.thighR)).dot(right)],
    });
  }
  return frames;
}

describe('a dive, as the body shows it', () => {
  const dives = [dive(3.5, 0.33), dive(6, 0.33), dive(3.5), dive(3.5, 0.33, 2), dive(0, 0.33), dive(1.5)];

  it('the knees stay in line with the hips the whole way down and up: they never swing out to the sides', () => {
    for (const frames of dives) for (const f of frames) expect(Math.max(...f.out)).toBeLessThan(0.15);
  });

  it('the knees never go through the floor', () => {
    for (const frames of dives) for (const f of frames) expect(Math.min(...f.knees.map((k) => k.y))).toBeGreaterThan(0.04);
  });

  it('the chest lands first and the legs last: the feet are still up behind when the body slides', () => {
    for (const frames of dives) {
      const f = frames.find((x) => x.t >= 0.5)!;
      expect(f.chest.y).toBeLessThan(0.3);
      expect(Math.min(...f.feet.map((p) => p.y))).toBeGreaterThan(f.hips.y + 0.3);
    }
  });

  it('a diver gets up off their hands: both on the floor, and one foot under the body before the other', () => {
    for (const frames of dives) {
      const up = frames.find((x) => x.left <= 0.42)!;
      for (const w of up.wrists) expect(w.y).toBeLessThan(0.12);
      expect(up.chest.y).toBeGreaterThan(0.4);
      const split = frames.find((x) => x.left <= 0.33)!;
      const back = split.feet.map((p) => Math.hypot(p.x - split.hips.x, p.z - split.hips.z)).sort((m, n) => m - n);
      expect(back[0]).toBeLessThan(0.25);
      expect(back[1]).toBeGreaterThan(0.45);
    }
  });

  it('a dive from a run is not the one from standing: longer in the air, and the heels whip up higher and faster as the body lands', () => {
    const look = (frames: ReturnType<typeof dive>) => {
      const bend = frames.map((f) => Math.max(...f.knees.map((k, i) => k.clone().sub(f.thighs[i]).angleTo(f.feet[i].clone().sub(k)))));
      const kick = frames.map((f, i) => (f.t > 0.38 && f.t < 0.6 ? (bend[i] - bend[i - 1]) / DT : 0));
      return {
        /** the hips a quarter of a second in: off the ground still, or nearly down */
        air: frames.find((f) => f.t >= 0.25)!.hips.y,
        heels: Math.max(...frames.filter((f) => f.t > 0.38 && f.t < 0.7).flatMap((f) => f.feet.map((p) => p.y))),
        kick: Math.max(...kick),
      };
    };
    const still = look(dive(0, 0.33));
    const run = look(dive(5, 0.33));
    expect(run.air).toBeGreaterThan(still.air + 0.02);
    expect(run.heels).toBeGreaterThan(still.heels + 0.15);
    // (rad/s: a sprinter's knee bends at up to about 20)
    expect(run.kick).toBeGreaterThan(still.kick * 1.5);
    expect(run.kick).toBeLessThan(25);
  });
});
