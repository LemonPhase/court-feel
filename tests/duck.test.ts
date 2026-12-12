import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COURT, PLAYER, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { CameraRig, SteadyEye, type FollowTarget } from '../src/camera/cameraRig';
import { pastTheNet } from '../src/game/netLimits';
import { Athlete } from '../src/game/athlete';

// Going under the net out wide on a chase (FIVB 10.1.2), the player ducks: a crouched run, the trunk
// bent forward until the head passes under the net's bottom band, a little slower than a run. The
// drawn body goes under with the simulated one (the net does not hold its head, hands or feet back),
// and so do your eyes in first person.

const DT = 1 / SIM.hz;
const BAND = COURT.netHeightMen - COURT.netDepth;

/** a home OH at (x, z) running at the net (-z), its team chasing on side `chase`, drawn and seen through its eyes */
function runner(x: number, z: number, chase: 1 | -1 | 0, role: 'OH' | 'MB' = 'OH') {
  const a = new Athlete(role, 1);
  a.isUser = true;
  a.place(x, z, 0);
  a.chaseSide = chase;
  const v = new AthleteView(a, makeKit(0, false, 1));
  v.netTop = COURT.netHeightMen;
  v.setFirstPerson(true);
  const eye = new SteadyEye();
  const rig = new CameraRig(16 / 9);
  rig.setMode('fp');
  const target: FollowTarget = { root: new THREE.Vector3(), eye: new THREE.Vector3(), sprint: 0, height: a.height, side: 1 };
  let t = 0;
  const step = () => {
    t += DT;
    Object.assign(a.cmd, { moveX: 0, moveZ: -1, sprint: true, faceYaw: 0 });
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
    eye.update(v.eyePos, a.rpos, a.ryaw, a.height, a.state === 'air', DT, a.duck > 0);
    target.root.copy(a.rpos);
    target.eye.copy(eye.at);
    target.freeOfNet = pastTheNet(a.rpos.x, a.rpos.z, a.side, a.duck);
    rig.update(DT, target);
  };
  return { a, v, rig, step };
}

/** the top of the head: the skull's base and 0.11 body heights up the head (`dimsFor`: the skull's base is at 0.89) */
function headTop(r: ReturnType<typeof runner>): number {
  const head = r.v.rig.bones.head;
  const up = new THREE.Vector3(0, 0.11 * r.a.height, 0).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
  return head.getWorldPosition(new THREE.Vector3()).y + up.y;
}

describe('ducking under the net', () => {
  it('away from the net, or in the court, or with no chase, nobody ducks', () => {
    const far = runner(4.9, 3, 1);
    far.step();
    expect(far.a.duck).toBe(0);
    const court = runner(2, 1, 1);
    for (let i = 0; i < 120; i++) court.step();
    expect(court.a.duck).toBe(0);
    const none = runner(4.9, 1, 0);
    for (let i = 0; i < 120; i++) none.step();
    expect(none.a.duck).toBe(0);
    expect(none.a.pos.z).toBeCloseTo(PLAYER.feetOffNet, 6);
  });

  it('under the net the run is slower: about two thirds of a run', () => {
    const r = runner(4.9, 4, 1);
    let open = 0;
    let under = Infinity;
    for (let i = 0; i < 400 && r.a.pos.z > -1.5; i++) {
      r.step();
      if (r.a.pos.z > 1.5) open = Math.max(open, r.a.speed);
      if (Math.abs(r.a.pos.z) < PLAYER.duck.full) under = Math.min(under, r.a.speed);
    }
    expect(r.a.pos.z).toBeLessThan(-1.5);
    expect(under).toBeLessThan(open * (PLAYER.duck.speed + 0.1));
    expect(under).toBeGreaterThan(open * (PLAYER.duck.speed - 0.15));
  });

  it('under the net the head, and your eyes, are below its bottom band, and they go past it with you', () => {
    for (const role of ['OH', 'MB'] as const) {
      const r = runner(4.9, 2.5, 1, role);
      let highest = -Infinity;
      let lens = -Infinity;
      for (let i = 0; i < 400 && r.a.pos.z > -1; i++) {
        r.step();
        if (Math.abs(r.a.pos.z) < 0.15) {
          highest = Math.max(highest, headTop(r));
          lens = Math.max(lens, r.rig.camera.position.y);
        }
      }
      expect(highest).toBeLessThan(BAND);
      expect(lens).toBeLessThan(BAND);
      // over there now: the head, the feet and the lens are over there too
      expect(r.v.rig.bones.head.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(0);
      expect(r.v.rig.bones.footL.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(0);
      expect(r.v.rig.bones.footR.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(0);
      expect(r.rig.camera.position.z).toBeLessThan(0);
    }
  });

  it('stood up again over there, the body is upright', () => {
    const r = runner(4.9, 1.5, 1);
    for (let i = 0; i < 400 && r.a.pos.z > -2.2; i++) r.step();
    expect(r.a.duck).toBe(0);
    for (let i = 0; i < 30; i++) r.step();
    expect(headTop(r)).toBeGreaterThan(r.a.height * 0.9);
  });
});
