import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, CONTACT } from '../src/config';
import { SetterBrain } from '../src/ai/setter';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { SETTER_SPOT } from '../src/game/plays';
import { HANDS_FWD, HANDS_UP, setHop } from '../src/game/setJump';
import { DT, scene } from './scene';

const OH_TARGET = { x: -4.05, y: 3.25, z: 0.9 };
const TIPS = ['index', 'middle', 'ring', 'little', 'thumb'].flatMap((d) => [`${d}TipL`, `${d}TipR`]);

/**
 * An AI setter on its spot facing the outside, a pass coming down to `to` at standing hands height
 * (in front of the setter's spot when not given), played in a real simulation with the setter drawn
 * every step. Returns the ball, the body and the drawn hands at the moment the set leaves.
 */
function aiSet(o: { jumps?: boolean; to?: { x: number; z: number } } = {}) {
  const r = aiPlay(o);
  if (!r.set) throw new Error('no set');
  return r;
}

/** as `aiSet`, but the setter may leave the ball (`set`: whether it was set); also where the pass is at the top of a set jump, the arms up (`topZ`) */
function aiPlay(o: { jumps?: boolean; to?: { x: number; z: number } } = {}) {
  const s = scene({ seed: 5 });
  const a = s.athlete('S', 1, { x: SETTER_SPOT.x, z: SETTER_SPOT.z, yaw: Math.PI / 2 });
  const brain = new SetterBrain(a, SETTER_SPOT, Math.PI / 2);
  brain.jumps = !!o.jumps;
  brain.call = () => ({ target: OH_TARGET, apex: OH_TARGET.y + 1.65, hitter: null });
  s.sim.setBrain(a, brain);
  const to = o.to ?? { x: SETTER_SPOT.x - HANDS_FWD, z: SETTER_SPOT.z };
  s.send(
    { from: { x: -1, y: 0.85, z: 6.4 }, to: { x: to.x, y: a.height + HANDS_UP, z: to.z }, apex: 4.4 },
    { athlete: null, kind: 'pass', side: 1 },
  );
  const view = new AthleteView(a, makeKit(0, false, 1));
  const ball = s.sim.ball;
  const top = { x: 0, y: 0, z: 0 };
  const pred = ball.ensurePrediction(s.sim.env);
  pred.posAt(pred.descendThrough(a.height + HANDS_UP + setHop(a, 0).H + CONTACT.setReachUp, s.sim.simTime), top);
  const tip = new THREE.Vector3();
  /** the drawn fingertip nearest the ball's surface (m off it) */
  const fingersOff = (p: THREE.Vector3) => {
    let best = Infinity;
    for (const n of TIPS) {
      (view.rig.bones as Record<string, THREE.Object3D>)[n].getWorldPosition(tip);
      best = Math.min(best, tip.distanceTo(p) - BALL.radius);
    }
    return best;
  };
  const set = s.run(4, () => {
    a.interpolate(1);
    a.ballPos = ball.active ? new THREE.Vector3(ball.pos.x, ball.pos.y, ball.pos.z) : null;
    a.ballVel = ball.active ? ball.state.v : null;
    view.passZone = s.sim.contact.platformPoint(a, view.passZone ?? new THREE.Vector3());
    view.setZone = s.sim.contact.handsPoint(a, view.setZone ?? new THREE.Vector3());
    if (ball.active) a.lookAt.set(ball.pos.x, ball.pos.y, ball.pos.z);
    a.alert = 1;
    view.update(DT, s.sim.simTime);
    return ball.lastTouch?.athlete === a;
  });
  const at = set ? a.action!.contactPoint.clone() : new THREE.Vector3(NaN, NaN, NaN);
  return { a, set, at, topZ: top.z, feetY: a.pos.y, handsY: a.pos.y + a.height + HANDS_UP, fingersOff: fingersOff(at) };
}

describe('an AI setter sets the ball off its hands', () => {
  it('a pass is played at the hands, above the forehead: not half a metre over them', () => {
    for (const jumps of [false, true]) {
      const r = aiSet({ jumps });
      expect(Math.abs(r.at.y - r.handsY), `jumps: ${jumps}`).toBeLessThan(0.08);
    }
  });

  it('the hands are drawn on the ball as it leaves: the fingers touch it, from the floor and in a jump set', () => {
    for (const jumps of [false, true]) expect(aiSet({ jumps }).fingersOff, `jumps: ${jumps}`).toBeLessThan(0.04);
  });

  it('a tight pass is met with the arms up, before it gets to the net', () => {
    // (passes that would come down to the hands 0.05 to 0.25 m off the net, along it either side of the setter)
    for (const z of [0.05, 0.15, 0.25]) {
      for (const dx of [-0.3, 0.3]) {
        const r = aiSet({ to: { x: SETTER_SPOT.x - HANDS_FWD + dx, z } });
        const at = `${z} m off the net, ${dx} m along it`;
        expect(r.at.y - r.handsY, at).toBeGreaterThan(0.1);
        expect(r.at.y - r.handsY, at).toBeLessThan(CONTACT.setReachUp + 0.06);
        expect(r.at.z, at).toBeGreaterThan(BALL.radius);
        expect(r.fingersOff, at).toBeLessThan(0.04);
      }
    }
  });

  it('a tight pass in a jump set is met at the top of the hop, at the hands: the jump already takes it higher, the arms do not go up as well', () => {
    for (const z of [0.05, 0.15, 0.25]) {
      for (const dx of [-0.3, 0.3]) {
        const r = aiSet({ jumps: true, to: { x: SETTER_SPOT.x - HANDS_FWD + dx, z } });
        const at = `${z} m off the net, ${dx} m along it`;
        expect(r.feetY, at).toBeGreaterThan(0.1);
        expect(Math.abs(r.at.y - r.handsY), at).toBeLessThan(0.08);
        expect(r.at.z, at).toBeGreaterThan(BALL.radius);
        expect(r.fingersOff, at).toBeLessThan(0.04);
      }
    }
  });

  it('a pass at the tape even at the top of a set jump is played up there, the arms up, before the whole ball is over (issue #135)', () => {
    // (passes that would come down to the standing hands 0.3 and 0.4 m over the net: at the top of
    // the hop, the arms up, a few centimetres either side of it)
    for (const z of [-0.3, -0.4]) {
      for (const dx of [-0.3, 0.3]) {
        const r = aiSet({ jumps: true, to: { x: SETTER_SPOT.x - HANDS_FWD + dx, z } });
        const at = `${z} m over the net, ${dx} m along it`;
        expect(r.feetY, at).toBeGreaterThan(0.1);
        expect(r.at.y - r.handsY, at).toBeGreaterThan(0.1);
        expect(r.at.y - r.handsY, at).toBeLessThan(CONTACT.setReachUp + 0.06);
        expect(r.at.z, at).toBeGreaterThan(-BALL.radius);
      }
    }
  });

  it('a pass wholly over the net at the top of a set jump is left to them (rule 11.4.1); one just short of it is set', () => {
    // (passes that would come down to the standing hands 0.48 and 0.44 m over the net: at the top
    // of the hop, the arms up, the whole ball just past the net, and just short of it)
    const to = (z: number) => ({ x: SETTER_SPOT.x - HANDS_FWD, z });
    const over = aiPlay({ jumps: true, to: to(-0.48) });
    expect(over.topZ).toBeLessThan(-BALL.radius);
    expect(over.set).toBe(false);
    const short = aiPlay({ jumps: true, to: to(-0.44) });
    expect(short.topZ).toBeGreaterThan(-BALL.radius);
    expect(short.set).toBe(true);
    expect(short.at.z).toBeGreaterThan(-BALL.radius);
  });
});
