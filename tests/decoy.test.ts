import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AI, PLAYER } from '../src/config';
import { HitterBrain } from '../src/ai/hitter';
import { planToPoint } from '../src/game/approach';
import { laneFor } from '../src/game/plays';
import { yawFromDir } from '../src/core/mathx';
import { scene } from './scene';

/**
 * Our outside on a called run: its approach planned to meet a set at its lane. The setter sets
 * someone else (a back set to the right side) `before` s before this hitter's plant, or its
 * takeoff (negative: after it). Does it jump, and how much of its run does it make?
 */
function runWithSetElsewhere(before: number, from: 'plant' | 'takeoff' = 'plant') {
  const s = scene({ seed: 3, touches: 'none' });
  const lane = laneFor('OH', 1);
  const a = s.athlete('OH', 1, { x: lane.sx, z: lane.sz });
  const brain = new HitterBrain(a, lane);
  s.sim.setBrain(a, brain);
  const now = s.sim.simTime;
  const runYaw = yawFromDir(lane.x - lane.sx, lane.z - lane.sz);
  const contact = new THREE.Vector3(lane.x, a.standReach + 0.6, lane.z);
  const plan = planToPoint(a, now, contact, now + 1.6, runYaw, runYaw)!;
  expect(plan).not.toBeNull();
  brain.runPlan(plan, s.sim);
  const start = { x: a.pos.x, z: a.pos.z };
  let sent = false;
  let jumped = false;
  let ran = 0;
  let takeoff = 0;
  s.run(3, () => {
    ran = Math.max(ran, Math.hypot(a.pos.x - start.x, a.pos.z - start.z));
    if (!sent && s.sim.simTime >= plan.tPress + (from === 'takeoff' ? plan.hold : 0) - before) {
      sent = true;
      s.send({ from: { x: 0.8, y: 2.6, z: 0.6 }, to: { x: 3.9, y: 3.0, z: 0.9 }, apex: 4.2 }, { athlete: null, kind: 'set', side: 1 });
    }
    if (a.airborne && !jumped) {
      jumped = true;
      takeoff = Math.hypot(a.pos.x - start.x, a.pos.z - start.z);
    }
    return false;
  });
  return { jumped, ran, takeoff, phase: brain.phase };
}

describe('a hitter the set does not go to (Mini Rally, issue #133)', () => {
  it('saw the set go elsewhere before its plant: the whole approach, and no jump (a decoy pulls up)', () => {
    const r = runWithSetElsewhere(AI.decoy.read + 0.15);
    expect(r.jumped).toBe(false);
    // it ran the approach all the way in to where it would have left the floor (the run is the
    // decoy: it holds their middle), and is ready again for the next ball
    const hit = runWithSetElsewhere(-0.05);
    expect(r.ran).toBeGreaterThan(0.9 * hit.takeoff);
    expect(r.phase).toBe('ready');
  });

  it('saw it on its plant: it stops there, as late as the moment it would leave the floor (MatusGib, 2026-12-03: pins still jumped after the set)', () => {
    // read halfway through the plant
    const r = runWithSetElsewhere(AI.decoy.read - PLAYER.loadMin / 2);
    expect(r.jumped).toBe(false);
    expect(r.phase).toBe('ready');
  });

  it('the setter still had the ball as it left the floor: it cannot tell, and jumps', () => {
    // read just after its takeoff
    expect(runWithSetElsewhere(AI.decoy.read - 0.05, 'takeoff').jumped).toBe(true);
    // a first-tempo hitter is in the air as the setter touches it: it always jumps
    expect(runWithSetElsewhere(-0.05, 'takeoff').jumped).toBe(true);
  });
});
