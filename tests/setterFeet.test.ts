import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SetterBrain } from '../src/ai/setter';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { Athlete } from '../src/game/athlete';
import { yawFromDir } from '../src/core/mathx';
import { DT, scene } from './scene';

// How a setter's feet get to the ball (drawn: the simulation moves a point). What a court has: "beat the ball to the spot, square the
// shoulders to the target, and then set" (The Art of Coaching Volleyball), "get to your setter slot before the ball is passed and
// move from there"; the feet "form a stable platform" (USA Volleyball, Thoughts for Setters). In system a setter waits still; on the
// run the last two steps are right, left ("attack the ball with your right foot", "by the time the left foot closes ... the hands are
// already in position", Marco Meoni), and both are down before the touch. Nobody steps on it.

const POS = new THREE.Vector3();
const VEL = new THREE.Vector3();

interface Foot {
  stepping: boolean;
  plant: THREE.Vector3;
}

/** an AI setter who starts at `from`, taking a pass to `at` and setting it to the left pin: when each foot was off the floor, from the touch */
function run(from: { x: number; z: number }, at: { x: number; z: number }, o: { jumps?: boolean; id?: number } = {}) {
  const target = { x: -4.05, y: 3.25, z: 0.9 };
  const yaw = at.z < 1.5 ? Math.PI / 2 : yawFromDir(target.x - at.x, target.z - at.z);
  const s = scene({ seed: 3 });
  const a = s.athlete(
    'S',
    1,
    { ...from, yaw },
    {
      brain: (x: Athlete) => {
        const b = new SetterBrain(x, from, yaw);
        b.jumps = !!o.jumps;
        b.accuracy = 0;
        b.call = () => ({ target, apex: 5, hitter: null, far: 0 });
        return b;
      },
    },
  );
  Object.defineProperty(a, 'id', { value: o.id ?? 5 });
  const v = new AthleteView(a, makeKit(0, false, 1));
  const zone = new THREE.Vector3();
  const feet = (v as unknown as { feet: [Foot, Foot] }).feet;
  const log: { t: number; up: [boolean, boolean]; handsY: number; speed: number; eyes: THREE.Vector3 }[] = [];
  v.setZone = zone;
  const draw = () => {
    const { sim } = s;
    a.interpolate(1);
    a.ballPos = sim.ball.active ? POS.copy(sim.ball.pos) : null;
    a.ballVel = sim.ball.active ? VEL.copy(sim.ball.state.v) : null;
    v.flight = sim.ball.active ? sim.ball.ensurePrediction(sim.env) : null;
    sim.contact.handsPoint(a, zone);
    if (sim.ball.active) a.lookAt.copy(sim.ball.pos);
    a.alert = sim.ball.active ? 1 : 0;
    v.update(DT, sim.simTime);
  };
  for (let i = 0; i < 30; i++) {
    s.step();
    draw();
  }
  const f = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  s.send(
    { from: { x: -1, y: 0.85, z: 6.4 }, to: { x: at.x + f.x * 0.14, y: 2.07, z: at.z + f.z * 0.14 }, apex: 4.4 },
    { athlete: null, kind: 'pass', side: 1 },
  );
  let touch = -1;
  for (let i = 0; i < 400 && touch < 0; i++) {
    s.step();
    draw();
    const eyes = new THREE.Vector3(0, 0, -1).applyQuaternion(v.rig.bones.head.getWorldQuaternion(new THREE.Quaternion()));
    const wrist = v.rig.bones.handR.getWorldPosition(new THREE.Vector3());
    log.push({ t: s.sim.simTime, up: [feet[0].stepping, feet[1].stepping], handsY: wrist.y - a.pos.y, speed: a.speed, eyes });
    if (a.action?.resolved) touch = a.action.contactT;
  }
  expect(touch, 'it was set').toBeGreaterThan(0);
  return log.map((l) => ({ ...l, t: l.t - touch }));
}

/** from the run: behind, either side, deep and shallow */
const CHASES = [
  [
    { x: 1.1, z: 1.5 },
    { x: 1.5, z: 5.2 },
  ],
  [
    { x: 1.1, z: 0.7 },
    { x: -1, z: 4 },
  ],
  [
    { x: 1.1, z: 0.7 },
    { x: 3.2, z: 4 },
  ],
  [
    { x: 1.1, z: 0.7 },
    { x: 1.3, z: 3.4 },
  ],
  [
    { x: 3, z: 5 },
    { x: 1, z: 3 },
  ],
] as const;

describe("a setter's feet", () => {
  it('in system, there already, they stand still under it: no patter for the last 0.6 s but the one step into the stance', () => {
    for (const id of [1, 2, 3, 4, 5, 6]) {
      const log = run({ x: 1.1, z: 0.65 }, { x: 1.1, z: 0.65 }, { id });
      const late = log.filter((l) => l.t > -0.6);
      let steps = 0;
      for (let i = 1; i < late.length; i++) for (const k of [0, 1]) if (late[i].up[k] && !late[i - 1].up[k]) steps++;
      // (at the most the right foot steps in and the left closes)
      expect(steps, `setter ${id}`).toBeLessThanOrEqual(2);
    }
  });

  it('on the run they beat the ball to the spot: both feet are down as it is touched, neither steps on it', () => {
    for (const [from, at] of CHASES)
      for (const id of [1, 4, 7]) {
        const log = run(from, at, { id });
        // (the last that came down had been down a few hundredths of a second)
        for (const l of log.filter((x) => x.t > -0.045))
          expect(l.up, `from ${from.x}, ${from.z} at ${l.t.toFixed(3)}`).toEqual([false, false]);
      }
  });

  it('in system the setter looks across the net while the pass is up, and is back on the ball well before the touch', () => {
    const log = run({ x: 1.1, z: 0.65 }, { x: 1.1, z: 0.65 });
    // (facing the left pin, across the net is to the right: -z)
    const across = log.filter((l) => l.t > -1 && l.t < -0.6).map((l) => l.eyes.z);
    expect(Math.min(...across)).toBeLessThan(-0.45);
    for (const l of log.filter((x) => x.t > -0.35)) {
      expect(l.eyes.z, `at ${l.t.toFixed(2)}`).toBeGreaterThan(-0.2);
      expect(l.eyes.y).toBeGreaterThan(0.3);
    }
  });

  it('on the run the eyes stay on the ball', () => {
    const log = run({ x: 1.1, z: 0.7 }, { x: 3.2, z: 4 });
    for (const l of log.filter((x) => x.t > -1 && x.t < -0.6)) expect(l.eyes.y).toBeGreaterThan(0.25);
  });

  it('the last steps are right, then left, and by then the hands are on their way up', () => {
    for (const [from, at] of CHASES) {
      const log = run(from, at);
      const down = [-Infinity, -Infinity];
      for (let i = 1; i < log.length; i++) for (const k of [0, 1]) if (!log[i].up[k] && log[i - 1].up[k]) down[k] = log[i].t;
      const last = Math.max(...down);
      expect(last).toBeLessThan(-0.04);
      // ("by the time the left foot closes the hands are already in position": above the shoulders)
      expect(log.find((l) => l.t >= Math.max(last, -0.2))!.handsY).toBeGreaterThan(1.5);
    }
  });
});
