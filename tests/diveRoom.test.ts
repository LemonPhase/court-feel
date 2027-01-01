import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COURT, PLAYER, SIM, type PositionId } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { CameraRig, type FollowTarget } from '../src/camera/cameraRig';
import { Athlete } from '../src/game/athlete';
import { diveSpeedAfter } from '../src/game/dive';
import { idleIntent } from '../src/game/intent';
import { BOARD_X, BOARD_Z } from '../src/physics/ball';
import { pastTheNet } from '../src/game/netLimits';
import { headlessGame } from './headlessGame';

// A diver's whole body, as it is drawn, meets the boards, the posts and the referee's stand: the
// play stops the body's spot on the floor, and the arms reach up to 0.72 of the body's height
// further (`PLAYER.diveBody`). And before the serve the other side of the net is closed.

const DT = 1 / SIM.hz;
const B = PLAYER.diveBody;
const TOL = 0.03;

/** a player at (x, z) going `yaw`'s way at `speed`, who dives; every drawn joint, every step, to `each` */
function diveFrom(
  pos: PositionId,
  x: number,
  z: number,
  yaw: number,
  speed: number,
  each: (w: THREE.Vector3) => void,
  refSide: 1 | -1 = 1,
) {
  const a = new Athlete(pos, 1);
  a.refSide = refSide;
  a.place(x, z, yaw);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const bones: THREE.Object3D[] = [...v.rig.mesh.skeleton.bones];
  const go = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  let t = 0;
  const step = () => {
    t += DT;
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
  };
  for (let i = 0; i < 20; i++) {
    Object.assign(a.cmd, { moveX: 0, moveZ: 0, faceYaw: yaw });
    a.place(x, z, yaw);
    step();
  }
  Object.assign(a.cmd, { moveX: 0, moveZ: 0, faceYaw: null });
  a.vel.set(go.x * speed, 0, go.z * speed);
  const began = a.dive(yaw);
  const w = new THREE.Vector3();
  const from = { x: a.pos.x, z: a.pos.z };
  if (began) {
    a.startAction('pass', t);
    while (a.state === 'dive') {
      step();
      for (const b of bones) each(b.getWorldPosition(w));
    }
  }
  return { a, began, slid: Math.hypot(a.pos.x - from.x, a.pos.z - from.z) };
}

describe('a dive and the boards, the posts and the referee’s stand', () => {
  it('a dive at the boards stops where the hands meet them: no part of the body goes into them', () => {
    for (const pos of ['L', 'OH', 'MB'] as PositionId[])
      for (const speed of [0, 3, 6.5]) {
        const H = new Athlete(pos, 1).height;
        // (just far enough off for the dive to begin, then a slide that would carry it on into them)
        const off = B.reach * H + B.board + 0.15;
        let deepest = -Infinity;
        const side = diveFrom(pos, BOARD_X - off, 4, -Math.PI / 2, speed, (w) => (deepest = Math.max(deepest, w.x)));
        expect(side.began).toBe(true);
        expect(deepest).toBeLessThan(BOARD_X - B.board + TOL);
        deepest = -Infinity;
        const end = diveFrom(pos, 2, BOARD_Z - off, Math.PI, speed, (w) => (deepest = Math.max(deepest, w.z)));
        expect(end.began).toBe(true);
        expect(deepest).toBeLessThan(BOARD_Z - B.board + TOL);
      }
  });

  it('nobody throws themselves at the boards from right by them: the dive is not begun, and away from them it is', () => {
    const at = BOARD_X - PLAYER.boardRoom;
    const into = diveFrom('OH', at, 4, -Math.PI / 2, 4, () => {});
    expect(into.began).toBe(false);
    expect(into.a.state).toBe('ground');
    const away = diveFrom('OH', at, 4, Math.PI / 2, 4, () => {});
    expect(away.began).toBe(true);
  });

  it('a dive at the post or the referee’s stand stops short of them', () => {
    for (const speed of [0, 6.5]) {
      // at the post on the -x side, then at the +x one with the referee's stand beyond it
      for (const sx of [-1, 1]) {
        let nearest = Infinity;
        let inStand = false;
        const R = COURT.refStand;
        const r = diveFrom('OH', sx * COURT.postX, 3.2, 0, speed, (w) => {
          if (w.y < 2.4) nearest = Math.min(nearest, Math.hypot(w.x - sx * COURT.postX, w.z));
          if (w.x > COURT.postX + R.at - R.front + TOL && w.x < COURT.postX + R.at + R.back && Math.abs(w.z) < R.halfDepth - TOL)
            inStand = true;
        });
        expect(r.began).toBe(true);
        expect(nearest).toBeGreaterThan(COURT.padRadius - TOL);
        expect(inStand).toBe(false);
      }
    }
  });

  it('after a change of ends the stand is by the -x post: a dive there stops short of it, and slides on where it stood', () => {
    // (a match turns the hall: `setEnds` in src/world/arena.ts)
    const R = COURT.refStand;
    const at = COURT.postX + R.at + 0.1;
    const H = new Athlete('OH', 1).height;
    // from 1.6 m off the net's line straight at the stand's place, on either side of the court
    const dive = (sx: 1 | -1, refSide: 1 | -1) => {
      let inPlace = false;
      const r = diveFrom(
        'OH',
        sx * at,
        R.halfDepth + B.reach * H + 0.3,
        0,
        6.5,
        (w) => {
          const ax = w.x * sx;
          if (ax > COURT.postX + R.at - R.front + TOL && ax < COURT.postX + R.at + R.back - TOL && Math.abs(w.z) < R.halfDepth - TOL)
            inPlace = true;
        },
        refSide,
      );
      expect(r.began).toBe(true);
      return inPlace;
    };
    expect(dive(-1, -1)).toBe(false);
    expect(dive(1, -1)).toBe(true);
    // (and as the hall is built, the other way round)
    expect(dive(1, 1)).toBe(false);
    expect(dive(-1, 1)).toBe(true);
  });

  it('in the open court a dive slides as far as it always did', () => {
    const speed = 6.5;
    let v = speed;
    let far = 0;
    let t = 0;
    while (t < PLAYER.diveAir || v > 0) {
      t += DT;
      v = diveSpeedAfter(v, t, DT);
      far += v * DT;
    }
    const r = diveFrom('OH', 0, 8, 0, speed, () => {});
    expect(r.began).toBe(true);
    expect(r.a.diveBlocked).toBe(false);
    expect(r.slid).toBeCloseTo(far, 6);
  });
});

describe('the camera and the other side of the net', () => {
  it('behind their end line your body is drawn where you are, not back at our side of the net', () => {
    for (const yaw of [0, Math.PI]) {
      const a = new Athlete('OH', 1);
      a.place(1, -(COURT.halfLength + 1.5), yaw);
      const v = new AthleteView(a, makeKit(0, false, 1));
      let t = 0;
      for (let i = 0; i < 30; i++) {
        t += DT;
        a.step(DT, t);
        a.interpolate(1);
        v.update(DT, t);
      }
      const hips = v.rig.bones.hips.getWorldPosition(new THREE.Vector3());
      expect(Math.abs(hips.z - a.rpos.z)).toBeLessThan(0.3);
      expect(Math.abs(v.eyePos.z - a.rpos.z)).toBeLessThan(0.5);
    }
  });

  it('behind their end line the camera is with you, on their side of the net, in first and in third person', () => {
    for (const mode of ['fp', 'tp'] as const)
      for (const yaw of [0, Math.PI]) {
        const rig = new CameraRig(16 / 9);
        rig.setMode(mode);
        rig.yaw = yaw;
        const root = new THREE.Vector3(1, 0, -(COURT.halfLength + 1.5));
        const target: FollowTarget = { root, eye: root.clone().setY(1.75), sprint: 0, height: 1.95, side: 1 };
        target.freeOfNet = pastTheNet(root.x, root.z, 1, 0);
        for (let i = 0; i < 60; i++) rig.update(DT, target);
        expect(rig.camera.position.z).toBeLessThan(0);
      }
  });
});

describe('before the serve the other side of the net is closed', () => {
  const phaseOf = (g: ReturnType<typeof headlessGame>) => (g.mode as unknown as { phase: string }).phase;

  it('between points nobody goes round the post to their side: you stop at the net’s line', () => {
    const g = headlessGame('rally', 'OH', 3);
    const me = g.seat.athlete;
    let placed = false;
    let crossed = false;
    for (let f = 0; f < 60 * 40 && !(placed && phaseOf(g) === 'serve'); f++) {
      if (!placed && phaseOf(g) === 'dead') {
        g.seat.place(COURT.postX + 1.7, 2, 0);
        placed = true;
      }
      const hands = { ...idleIntent(), yaw: g.seat.intent.yaw };
      if (placed) Object.assign(hands, { moveX: 0, moveZ: -1, steering: true });
      g.frame(hands);
      if (placed && me.pos.z * me.side < 0) crossed = true;
    }
    expect(placed).toBe(true);
    expect(crossed).toBe(false);
  }, 60_000);

  it('still over there when the serve comes, you are on your spot for it, and you stay there', () => {
    const g = headlessGame('rally', 'OH', 3);
    const me = g.seat.athlete;
    let placed = false;
    let served = false;
    for (let f = 0; f < 60 * 40; f++) {
      if (!placed && phaseOf(g) === 'dead') {
        // (left behind their end line after the point, and walking about there: the walk home gives up)
        g.seat.place(1, -(COURT.halfLength + 1.5), 0);
        placed = true;
      }
      const hands = { ...idleIntent(), yaw: g.seat.intent.yaw };
      if (placed && !served) Object.assign(hands, { moveX: f % 120 < 60 ? 0.4 : -0.4, moveZ: 0, steering: true });
      g.frame(hands);
      if (placed && phaseOf(g) === 'serve') served = true;
      if (served) expect(me.pos.z * me.side).toBeGreaterThan(0);
      if (served && phaseOf(g) === 'live') break;
    }
    expect(placed).toBe(true);
    expect(served).toBe(true);
  }, 60_000);
});
