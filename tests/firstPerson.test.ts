// First person: you look out of your own eyes, and what you see of your own body is solid (issue #163).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAMERA, CHARACTER, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { CameraRig, SteadyEye, type FollowTarget } from '../src/camera/cameraRig';
import { Athlete } from '../src/game/athlete';

const DT = 1 / SIM.hz;

/** you, standing at `z` (home side, facing the net), seen through your own eyes: the body, the eye and the lens move together every step */
function you(z = 6) {
  const a = new Athlete('OH', 1);
  a.isUser = true;
  a.place(0, z, 0);
  const v = new AthleteView(a, makeKit(0, false, 1));
  v.setFirstPerson(true);
  const eye = new SteadyEye();
  const rig = new CameraRig(16 / 9);
  rig.setMode('fp');
  const target: FollowTarget = { root: new THREE.Vector3(), eye: new THREE.Vector3(), sprint: 0, height: a.height, side: 1 };
  const s = {
    a,
    v,
    eye,
    rig,
    t: 0,
    step: () => {
      s.t += DT;
      a.step(DT, s.t);
      a.interpolate(1);
      v.update(DT, s.t);
      eye.update(v.eyePos, a.rpos, a.ryaw, a.height, a.state === 'air', DT);
      target.root.copy(a.rpos);
      target.eye.copy(eye.at);
      rig.update(DT, target);
    },
    /** look this way (radians; pitch negative is down) without moving anything else */
    look: (pitch: number, yaw = 0) => {
      rig.pitch = pitch;
      rig.yaw = yaw;
      rig.update(0, target);
      rig.camera.updateMatrixWorld(true);
      v.root.updateMatrixWorld(true);
    },
  };
  for (let i = 0; i < 40; i++) s.step();
  return s;
}

/** lean into a pass and hold the platform until the stance has settled */
function passing(s: ReturnType<typeof you>) {
  s.a.startAction('pass', s.t);
  for (let i = 0; i < 30; i++) s.step();
}

const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

describe('your eyes are in your head', () => {
  it('standing and leaning into a pass, the lens is where the eyes are: in front of the head, not over the feet', () => {
    const s = you();
    for (const stance of ['standing', 'passing']) {
      if (stance === 'passing') passing(s);
      s.look(-0.5);
      const lens = s.rig.camera.position;
      // the eyes: the head's, `fpEyeForward` towards where you look
      const eyes = s.v.eyePos.clone().add(new THREE.Vector3(0, 0, -CAMERA.fpEyeForward));
      expect(Math.hypot(lens.x - eyes.x, lens.z - eyes.z), stance).toBeLessThan(0.02);
      // the chest is behind the lens, not round it
      expect(lens.z, stance).toBeLessThan(world(s.v.rig.bones.chest).z - 0.1);
    }
  });

  it('the stride does not shake the view: the lens sways less than the head does', () => {
    const s = you(8);
    s.a.cmd.moveZ = -1;
    s.a.cmd.sprint = true;
    s.a.cmd.faceYaw = 0;
    for (let i = 0; i < 40; i++) s.step();
    let head = [Infinity, -Infinity];
    let lens = [Infinity, -Infinity];
    for (let i = 0; i < 60; i++) {
      s.step();
      const h = s.v.eyePos.x - s.a.rpos.x;
      const l = s.rig.camera.position.x - s.a.rpos.x;
      head = [Math.min(head[0], h), Math.max(head[1], h)];
      lens = [Math.min(lens[0], l), Math.max(lens[1], l)];
    }
    expect(head[1] - head[0]).toBeGreaterThan(0.02);
    expect(lens[1] - lens[0]).toBeLessThan(0.75 * (head[1] - head[0]));
  });

  it.each(['standing', 'passing'])(
    'turning round, the eye stays in the head: it does not trail behind it round the feet (%s)',
    (stance) => {
      const s = you();
      if (stance === 'passing') passing(s);
      // in first person the body turns as fast as you move the mouse: half a turn, at once
      s.a.cmd.faceYaw = Math.PI;
      let worst = 0;
      for (let i = 0; i < 0.6 / DT; i++) {
        s.step();
        worst = Math.max(worst, Math.hypot(s.eye.at.x - s.v.eyePos.x, s.eye.at.z - s.v.eyePos.z));
      }
      expect(Math.abs(s.a.ryaw)).toBeGreaterThan(3);
      expect(worst).toBeLessThan(0.02);
    },
  );
});

describe('what you see of your own body is solid', () => {
  /**
   * Every point of your body in view nearer the lens than this is cut away or dissolved, and through
   * it you see the floor: the body is one surface seen from outside
   */
  const lost = () => Math.max(CAMERA.fpNear, CHARACTER.fpFade.to);

  it('looking down, standing or in a pass, no part of the body in view is near enough to the lens to vanish', () => {
    const s = you();
    const mesh = s.v.rig.mesh;
    const head = mesh.skeleton.bones.indexOf(s.v.rig.bones.head);
    const pos = mesh.geometry.attributes.position;
    const si = mesh.geometry.attributes.skinIndex;
    const sw = mesh.geometry.attributes.skinWeight;
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    for (const stance of ['standing', 'passing']) {
      if (stance === 'passing') passing(s);
      for (const pitch of [-0.5, -0.9, CAMERA.fpPitchMin]) {
        s.look(pitch);
        const cam = s.rig.camera;
        let nearest = Infinity;
        for (let i = 0; i < pos.count; i++) {
          // the head is hidden (you look out of it)
          let hw = 0;
          for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === head) hw += sw.getComponent(i, k);
          if (hw > 0.5) continue;
          mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
          q.copy(p).project(cam);
          if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1 || p.clone().applyMatrix4(cam.matrixWorldInverse).z > 0) continue;
          nearest = Math.min(nearest, p.distanceTo(cam.position));
        }
        expect(nearest, `${stance}, looking down ${pitch}`).toBeGreaterThan(lost());
      }
    }
  });

  it('looking straight down, every line of sight into the collar ends on your neck or chest, none on the floor', () => {
    const s = you();
    for (const stance of ['standing', 'passing']) {
      if (stance === 'passing') passing(s);
      s.look(CAMERA.fpPitchMin);
      const mesh = s.v.rig.mesh;
      // the posed body as it is drawn, skinned once (a ray at the skinned mesh skins all of it again)
      const posed = mesh.geometry.clone();
      const p = new THREE.Vector3();
      for (let i = 0; i < posed.attributes.position.count; i++) {
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        posed.attributes.position.setXYZ(i, p.x, p.y, p.z);
      }
      posed.computeBoundingSphere();
      const body = new THREE.Mesh(posed, mesh.material);
      const neck = world(s.v.rig.bones.neck);
      const rc = new THREE.Raycaster();
      let lines = 0;
      const through: string[] = [];
      for (let x = -0.6; x <= 0.6; x += 0.03)
        for (let y = -1; y <= 0.2; y += 0.03) {
          rc.setFromCamera(new THREE.Vector2(x, y), s.rig.camera);
          // where the line passes the neck's height: inside the collar, round the neck
          const t = (neck.y - rc.ray.origin.y) / rc.ray.direction.y;
          if (t <= 0) continue;
          const at = rc.ray.at(t, new THREE.Vector3());
          if (Math.hypot(at.x - neck.x, at.z - neck.z) > 0.09) continue;
          lines++;
          const hit = rc.intersectObject(body, false)[0];
          if (!hit || hit.distance > t + 0.1) through.push(`(${x.toFixed(2)}, ${y.toFixed(2)})`);
        }
      expect(lines, stance).toBeGreaterThan(200);
      expect(through, stance).toEqual([]);
    }
  });
});
