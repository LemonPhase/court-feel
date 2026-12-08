import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PLAYER } from '../src/config';
import { ghostTrack, isInsideRun, planToPoint, simulateApproach } from '../src/game/approach';
import { Athlete } from '../src/game/athlete';

/** an outside hitter at their run's start, facing the net */
function hitter(x = -4.85, z = 3.7, hand: 1 | -1 = 1): Athlete {
  const a = new Athlete('OH', 1);
  a.isUser = true;
  a.hand = hand;
  a.place(x, z, 0);
  return a;
}

/** a ball met over (x, 0.9) at the top of a full jump, `inT` s from now */
function contactAt(a: Athlete, x: number, inT: number): { contact: THREE.Vector3; tc: number } {
  return { contact: new THREE.Vector3(x, a.standReach - 0.16 + a.jumpMax, 0.9), tc: inT };
}

describe('the planner hands the player a run to follow', () => {
  it('a curved run across the court never becomes an inside broad jump for the player', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -1, 2.2);
    const dir = new THREE.Vector3(contact.x - a.pos.x, 0, contact.z - a.pos.z);
    const total = dir.length();
    // (the AI would take this run inside)
    expect(isInsideRun(dir.normalize(), 1, total)).toBe(true);
    const p = planToPoint(a, 0, contact, tc, 0, 0, undefined, 0, 'bend')!;
    expect(p.inside).toBe(false);
    expect(p.carry).toBe(PLAYER.plantCarry);
    expect(p.bend).not.toBe(0);
  });

  it('the ghost stands still until the run starts and ends where the plan plants', () => {
    const a = hitter();
    const { contact, tc } = contactAt(a, -4.05, 2.2);
    const p = planToPoint(a, 0, contact, tc, 0, 0)!;
    const track = ghostTrack(a, p, 0);
    expect(track.length).toBeGreaterThan(10);
    for (const s of track) {
      if (s.t >= p.tStart - 1e-6) break;
      expect(s.moveX).toBe(0);
      expect(s.moveZ).toBe(0);
      expect(s.x).toBeCloseTo(a.pos.x, 6);
      expect(s.z).toBeCloseTo(a.pos.z, 6);
    }
    const plant = simulateApproach(a, 0, p.tStart, p.tPress, p.hold, p.dir, p.runYaw, p.airYaw, p.tPress, p.bend, p.total, p.carry);
    const last = track[track.length - 1];
    expect(Math.hypot(last.x - plant.pos.x, last.z - plant.pos.z)).toBeLessThan(0.02);
    expect(track.some((s) => s.sprint && Math.hypot(s.moveX, s.moveZ) > 0.9)).toBe(true);
  });
});
