import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHARACTER, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';

const DT = 1 / SIM.hz;

/** an AI athlete (or you) on our court facing the net, drawn every step; `each` before every step */
function drawn(o: { user?: boolean; alert?: number } = {}) {
  const a = new Athlete('OH', 1);
  a.isUser = !!o.user;
  a.place(0, 5, 0);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const L = new THREE.Vector3();
  const R = new THREE.Vector3();
  let t = 0;
  const run = (seconds: number, each: (feet: { L: THREE.Vector3; R: THREE.Vector3; t: number }) => void = () => {}) => {
    const end = t + seconds;
    while (t < end) {
      a.alert = o.alert ?? 1;
      t += DT;
      a.step(DT, t);
      a.interpolate(1);
      v.update(DT, t);
      v.rig.bones.footL.getWorldPosition(L);
      v.rig.bones.footR.getWorldPosition(R);
      each({ L, R, t });
    }
  };
  return { a, v, run };
}

describe('the feet, as the body shows them (CHARACTER.shuffle, CHARACTER.rhythm)', () => {
  it('a side step: moving across its body, the feet never cross (the lead foot steps out, the trail foot closes)', () => {
    for (const way of [1, -1]) {
      const s = drawn();
      s.a.cmd.faceYaw = 0;
      s.a.cmd.moveX = way;
      s.a.cmd.sprint = false;
      // (under way and into the side step first)
      s.run(0.4);
      let closest = Infinity;
      let fromX = NaN;
      s.run(1.2, ({ L, R }) => {
        // facing the net (-z) the body's right is +x: the right foot stays right of the left
        closest = Math.min(closest, R.x - L.x);
        if (Number.isNaN(fromX)) fromX = s.a.pos.x;
      });
      expect(Math.abs(s.a.pos.x - fromX), `way ${way}`).toBeGreaterThan(1);
      expect(closest, `way ${way}`).toBeGreaterThan(0.1);
    }
  });

  it('a sprint across the body is a crossover: the hips open towards the way, the shoulders stay square to the ball', () => {
    /** how far (rad) a pair of joints is turned from square to the net (+x across), towards +z */
    const turn = (l: THREE.Vector3, r: THREE.Vector3) => Math.atan2(r.z - l.z, r.x - l.x);
    for (const sprint of [true, false])
      for (const way of [1, -1]) {
        const s = drawn();
        s.a.cmd.faceYaw = 0;
        s.a.cmd.moveX = way;
        s.a.cmd.sprint = sprint;
        s.run(0.5);
        const B = s.v.rig.bones;
        const [l, r, cl, cr] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        let hips = 0;
        let shoulders = 0;
        let n = 0;
        s.run(0.5, () => {
          B.thighL.getWorldPosition(l);
          B.thighR.getWorldPosition(r);
          B.clavL.getWorldPosition(cl);
          B.clavR.getWorldPosition(cr);
          hips += turn(l, r);
          shoulders += turn(cl, cr);
          n++;
        });
        // (before: square at a sprint too, 0 rad: a forward run going sideways)
        if (sprint) expect((hips / n) * way, `way ${way}`).toBeGreaterThan(0.4);
        else expect(Math.abs(hips / n), `side step, way ${way}`).toBeLessThan(0.05);
        expect(Math.abs(shoulders / n), `${sprint ? 'sprint' : 'side step'}, way ${way}`).toBeLessThan(0.1);
      }
  });

  it('waiting for the ball, an AI player takes small steps on the spot, one foot then the other, about as often as `hz` pairs a second', () => {
    const s = drawn();
    s.run(1);
    let low = Infinity;
    s.run(0.5, ({ L, R }) => (low = Math.min(low, L.y, R.y)));
    const lifts = { L: 0, R: 0 };
    let up = { L: false, R: false };
    s.run(2, ({ L, R }) => {
      for (const [k, f] of [
        ['L', L],
        ['R', R],
      ] as const) {
        const now = f.y > low + CHARACTER.rhythm.lift * 0.5;
        if (now && !up[k]) lifts[k]++;
        up = { ...up, [k]: now };
      }
    });
    expect(lifts.L).toBeGreaterThanOrEqual(2);
    expect(lifts.R).toBeGreaterThanOrEqual(2);
    expect(lifts.L + lifts.R).toBeLessThanOrEqual(Math.ceil(2 * 2 * CHARACTER.rhythm.hz * 1.5));
    // still on its spot
    expect(Math.hypot(s.a.pos.x, s.a.pos.z - 5)).toBeLessThan(1e-6);
  });

  it('the steps on the spot are silent: no footstep is heard from a player waiting for the ball (they are drawn only)', () => {
    const s = drawn();
    let heard = 0;
    s.v.onFootstep = () => heard++;
    // (the first steps take the feet from where they were placed to the stance, and are heard)
    s.run(1);
    heard = 0;
    s.run(3);
    expect(heard).toBe(0);
    // a real step still is: off on a walk, the feet are heard
    s.a.cmd.faceYaw = 0;
    s.a.cmd.moveZ = -0.4;
    s.run(1);
    expect(heard).toBeGreaterThan(0);
  });

  it('not your own body (your eyes ride on it), and not between rallies', () => {
    for (const o of [{ user: true }, { alert: 0 }]) {
      const s = drawn(o);
      s.run(1);
      let low = Infinity;
      let high = -Infinity;
      s.run(2, ({ L, R }) => {
        low = Math.min(low, L.y, R.y);
        high = Math.max(high, L.y, R.y);
      });
      expect(high - low, JSON.stringify(o)).toBeLessThan(CHARACTER.rhythm.lift * 0.5);
    }
  });
});

describe('walking and running, as the body shows them (CHARACTER.gait)', () => {
  /** heading for the net at `cmd` of full speed: steps a second, the speed, and the floor time of the feet */
  function gait(cmd: number) {
    const s = drawn();
    const go = () => {
      s.a.cmd.faceYaw = 0;
      s.a.cmd.moveX = 0;
      s.a.cmd.moveZ = -cmd;
      s.a.cmd.sprint = false;
    };
    // (from well back: a run would reach the net)
    s.a.place(0, 11, 0);
    go();
    s.run(1, go);
    // (the ankles' height with a foot flat on the floor)
    const floor = Math.min(
      s.v.rig.bones.footL.getWorldPosition(new THREE.Vector3()).y,
      s.v.rig.bones.footR.getWorldPosition(new THREE.Vector3()).y,
    );
    let lead = 0;
    const at: number[] = [];
    let both = 0;
    let ticks = 0;
    const from = s.a.pos.z;
    const seconds = 1.5;
    s.run(seconds, ({ L, R, t }) => {
      go();
      // a step: the other foot takes the lead (facing -z, the foot further on is the lower z)
      const now = Math.sign(R.z - L.z);
      if (now !== 0 && now !== lead) {
        if (lead !== 0) at.push(t);
        lead = now;
      }
      ticks++;
      // (both ankles 5 cm or more above where they stand flat: no foot on the floor. A foot rolling
      // over its heel at the strike or its toes at the push lifts its ankle less)
      if (Math.min(L.y, R.y) > floor + 0.05) both++;
    });
    return { cadence: (at.length - 1) / (at[at.length - 1] - at[0]), speed: (from - s.a.pos.z) / seconds, flight: both / ticks };
  }

  it('a walk at about 1.3 m/s takes 1.7-2.0 steps a second (100-120 a minute), with a foot always on the floor', () => {
    const w = gait(0.4);
    expect(w.speed).toBeGreaterThan(1.1);
    expect(w.speed).toBeLessThan(1.6);
    expect(w.cadence).toBeGreaterThan(1.7);
    expect(w.cadence).toBeLessThan(2.0);
    expect(w.flight).toBe(0);
  });

  it('a run at about 3.3 m/s takes 2.6-3.1 steps a second (155-185 a minute), longer ones, and leaves the floor between them', () => {
    const w = gait(0.4);
    const r = gait(1);
    expect(r.speed).toBeGreaterThan(2.8);
    expect(r.cadence).toBeGreaterThan(2.6);
    expect(r.cadence).toBeLessThan(3.1);
    // (a runner goes faster by longer steps more than by quicker ones)
    expect(r.speed / r.cadence).toBeGreaterThan(1.4 * (w.speed / w.cadence));
    expect(r.flight).toBeGreaterThan(0.02);
  });
});
