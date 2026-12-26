import { describe, expect, it } from 'vitest';
import { CONTACT, SIM, TIMING } from '../src/config';
import { AIM_DEPTH, aimPitchFor, aimTargetFromLook, ContactSystem } from '../src/game/contact';
import type { Athlete } from '../src/game/athlete';
import { idleIntent } from '../src/game/intent';
import { softLaunch, softPeak, softTime, type HandsUp, type SoftShot } from '../src/game/softShot';
import { R } from '../src/physics/ball';
import { netClearance } from '../src/physics/solve';
import * as THREE from 'three';
import { scene } from './scene';

// Tips and roll shots as they are on film (men's Nations League, 2024-2026): 3.2-7.3 m/s off the
// fingers, level or a little down close to the net, on the floor in 0.5 to 1 s; rolls 5.5-9 m/s.

const TAPE = 2.43;

function send(shot: SoftShot, off: number, depth: number, hands: HandsUp[] = [], across = 0) {
  const p0 = { x: 0, y: 3.2, z: off };
  const T = softTime(shot, p0, across, -depth, TAPE, hands);
  const v = { x: 0, y: 0, z: 0 };
  const w = { x: 0, y: 0, z: 0 };
  softLaunch(shot, p0, across, -depth, T, v, w);
  const net = netClearance(p0, v, w)!;
  return {
    T,
    v,
    w,
    speed: Math.hypot(v.x, v.y, v.z),
    rise: Math.atan2(v.y, Math.hypot(v.x, v.z)),
    net: net.y,
    peak: softPeak(p0, v, w, T),
  };
}

/** a block across from the ball, its hands this high */
const block = (top: number): HandsUp[] => [{ x: 0, half: 0.3, top: () => top }];

describe('the flight of a tip', () => {
  it('with no block up it goes level or down over the tape and is on the floor in under 0.8 s', () => {
    for (const depth of [1.7, 2.3, 3.2]) {
      const t = send('tip', 0.8, depth);
      expect(t.rise).toBeLessThan(0.02);
      expect(t.T).toBeLessThan(0.8);
      expect(t.speed).toBeGreaterThan(3);
      expect(t.speed).toBeLessThan(6);
      expect(t.net).toBeGreaterThan(TAPE + R);
    }
  });

  it('from further off the net it has to climb more to clear the same block', () => {
    expect(send('tip', 1.6, 2.3, block(3.05)).peak).toBeGreaterThan(send('tip', 0.8, 2.3, block(3.05)).peak);
  });

  it('a block makes it climb over the fingers, and no higher: the higher the hands, the longer it hangs', () => {
    const none = send('tip', 0.8, 2.3);
    const low = send('tip', 0.8, 2.3, block(2.9));
    const high = send('tip', 0.8, 2.3, block(3.2));
    expect(low.T).toBeGreaterThan(none.T);
    expect(high.T).toBeGreaterThan(low.T);
    expect(high.net).toBeGreaterThan(3.2 + R);
    expect(high.net).toBeLessThan(3.2 + R + 0.35);
    // (hands out to the side are not in the way)
    expect(send('tip', 0.8, 2.3, [{ x: 1.5, half: 0.3, top: () => 3.2 }]).T).toBe(none.T);
  });

  it('never the hang time of a free ball, as it was: 1.15 s over nobody', () => {
    expect(send('tip', 0.9, 2).T).toBeLessThan(0.75);
  });
});

describe('the flight of a roll shot', () => {
  it('is quicker off the hand than a tip and has topspin', () => {
    const t = send('roll', 0.9, 4);
    expect(t.speed).toBeGreaterThan(send('tip', 0.9, 2.3).speed);
    expect(t.speed).toBeLessThan(9.2);
    expect(Math.hypot(t.w.x, t.w.z) / (2 * Math.PI)).toBeGreaterThan(3);
    expect(Math.hypot(t.w.x, t.w.z) / (2 * Math.PI)).toBeLessThan(6.1);
    // over the top: the ball turns the way it goes (towards -z: about -x)
    expect(t.w.x).toBeLessThan(0);
  });
});

describe('where you aim it', () => {
  const at = (depth: number, fp: boolean, soft?: SoftShot) =>
    -aimTargetFromLook(0, 0.9, 0, aimPitchFor(depth, fp), fp, 1, new THREE.Vector3(), soft).z;

  it('the look that spikes to the middle of the court tips it just behind the block and rolls it to the 3 m line', () => {
    const mid = (AIM_DEPTH[0] + AIM_DEPTH[1]) / 2;
    for (const fp of [false, true]) {
      expect(at(mid, fp)).toBeCloseTo(mid, 5);
      expect(at(mid, fp, 'tip')).toBeGreaterThan(1.7);
      expect(at(mid, fp, 'tip')).toBeLessThan(3.2);
      expect(at(mid, fp, 'roll')).toBeGreaterThan(3);
      expect(at(mid, fp, 'roll')).toBeLessThan(5.5);
      // looking up puts it deeper, down shorter, as with a spike
      expect(at(mid + 2, fp, 'tip')).toBeGreaterThan(at(mid, fp, 'tip'));
    }
  });
});

/** a player at the net in the air, a set coming down to their hand, the attack button tapped at these times (s before the ideal contact) */
function tap(...taps: number[]) {
  const FRAME = 1 / SIM.hz;
  const run = (presses: number[] | null) => {
    const s = scene({ dice: { roll: 0.5 }, hooks: { aimTargetFor: (_: Athlete, out: THREE.Vector3) => out.set(0, 0, -2.5) } });
    const me = s.athlete('OH', 1, { x: 0, z: 1, yaw: 0 }, { user: true });
    const seat = s.sim.seats[0];
    let ideal = -1;
    for (let f = 0; f < 200; f++) {
      const hands = idleIntent();
      if (f === 5) hands.pressed.push('jump');
      if (f === 41) hands.released.push('jump');
      if (f === 30)
        s.send({ from: { x: 0.3, y: 3.4, z: 0.9 }, to: { x: 0.18, y: 3.05, z: 0.8 }, time: 0.62 }, { athlete: null, kind: 'set', side: 1 });
      if (me.state === 'air' && ideal < 0) ideal = s.sim.contact.ideal(me, s.sim.simTime, 0.9)?.t ?? -1;
      const now = s.sim.simTime;
      for (const p of presses ?? []) {
        if (Math.abs(now - p) < FRAME / 2) hands.pressed.push('attack');
        if (Math.abs(now - p - 0.05) < FRAME / 2) hands.released.push('attack');
      }
      seat.hear(FRAME, hands);
      s.step();
    }
    return { ideal, ev: s.touches[0]?.ev };
  };
  const { ideal } = run(null);
  return run(taps.map((t) => ideal - t)).ev;
}

describe('the attack button', () => {
  const LEAD = ContactSystem.swingLead(0) + 0.05;
  it('tapped once is a tip', () => {
    const e = tap(LEAD);
    expect(e.shot).toBe('tip');
    expect(e.grade).toBe('Perfect');
  });

  it('tapped twice is a roll shot, whichever of the two taps was on time', () => {
    for (const taps of [
      [LEAD, LEAD - 0.1],
      [LEAD + 0.12, LEAD - 0.02],
    ]) {
      const e = tap(...taps);
      expect(e.shot).toBe('roll');
      expect(e.tip).toBe(true);
      expect(['Perfect', 'Good']).toContain(e.grade);
    }
  });

  it('a tap a little early waits for the ball: the hand is up, and the contact is still on the ball', () => {
    const e = tap(LEAD + TIMING.softMax - 0.12);
    expect(e.shot).toBe('tip');
    expect(e.grade).toBe('Early');
    expect(e.speed).toBeLessThan(CONTACT.soft.tip.speed + 0.5);
  });
});
