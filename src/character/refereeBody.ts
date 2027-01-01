import * as THREE from 'three';
import { REFEREE } from '../config';
import { clamp, clamp01, damp, lerp, smoothstep, wrapAngle } from '../core/mathx';
import { FINGERS } from './hand';
import { orientBone, setWorldQuat, twoBoneIK } from './ik';
import { refereeKit } from './kits';
import { refereeGear } from './refereeGear';
import { HANG, type ArmPose, type HandName } from './refereeSignals';
import { RefereeWalk, type Spot } from './refereeWalk';
import { buildRig, type BodyLook, type BoneName, type Rig } from './rig';

/**
 * A referee's body: the athletes' skeleton and mesh, moved as an official moves. The legs take the steps
 * of `RefereeWalk`; the trunk turns, leans and shifts its weight over them; the eyes lead the head, and
 * the head the chest; and each arm goes to a signal on an arc round its shoulder, the hand arriving last.
 */

const UP = new THREE.Vector3(0, 1, 0);
const _w = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _fore = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _side = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** how far each finger is bent at the knuckle and its middle (index, middle, ring, little), the thumb in over the palm, and the fingers' spread */
const HANDS: Record<HandName, { bend: readonly [number, number, number, number]; thumb: number; spread: number }> = {
  flat: { bend: [0.03, 0.03, 0.03, 0.03], thumb: 0.1, spread: 0.02 },
  four: { bend: [0.03, 0.03, 0.03, 0.03], thumb: 1, spread: 0.3 },
  two: { bend: [0.03, 0.03, 1, 1], thumb: 1, spread: 0.5 },
  point: { bend: [0.03, 1, 1, 1], thumb: 0.8, spread: 0 },
  loose: { bend: [0.2, 0.22, 0.24, 0.26], thumb: 0.2, spread: 0.02 },
  hold: { bend: [0.5, 0.52, 0.54, 0.56], thumb: 0.35, spread: 0.02 },
};
/** a finger closed into the palm (rad): at the knuckle, at its middle joint; and the thumb across */
const CLOSED = { knuckle: 1.45, mid: 1.75, thumb: 1.1 };

/** a move from rest to rest with no jerk in it, as a hand makes one (Flash and Hogan 1985) */
const reach = (u: number) => u * u * u * (10 - 15 * u + 6 * u * u);

/** what an arm is to do: a name (a new one begins a new move), and the pose, which may itself move */
export interface ArmWish {
  key: string;
  pose: ArmPose;
}

type Joint = 'w' | 'fore' | 'palm' | 'pole';
const JOINTS: readonly Joint[] = ['w', 'fore', 'palm', 'pole'];
type Shape = Record<Joint, THREE.Vector3> & { bend: [number, number, number, number]; thumb: number; spread: number };

/** an arm: where it is, and where its move began */
interface Arm {
  now: Shape;
  from: Shape;
  /** the wrist's speed (body heights a second), and what it was as the move began */
  v: THREE.Vector3;
  v0: THREE.Vector3;
  key: string;
  t: number;
  dur: number;
}

/** how the trunk is held */
export interface Bearing {
  /** watching a rally: knees soft, a little forward (0..1) */
  ready: number;
  /** the chest turned over the feet (rad, to their left) */
  turn: number;
  /** a breath blown through the whistle, 0..1 */
  blow: number;
  /** a nod, 0..1 */
  nod: number;
}

const A = REFEREE.arm;
const B_ = REFEREE.body;

export class RefereeBody {
  readonly rig: Rig;
  readonly root: THREE.Group;
  readonly walk: RefereeWalk;
  /** the middle of the body over the floor, and the way they face to signal */
  readonly pos = new THREE.Vector3();
  yaw = 0;
  /** how high (m) what they stand on is */
  floor = 0;
  /** what they look at */
  readonly look = new THREE.Vector3(0, 2, 0);
  private readonly arms: [Arm, Arm];
  private hipY: number;
  private readonly acc = { x: 0, z: 0 };
  private readonly was = { x: 0, z: 0 };
  private ready = 0;
  private still = 1;
  private turn = 0;
  private readonly head = { yaw: 0, pitch: 0, yawV: 0, pitchV: 0 };

  constructor(
    readonly height: number,
    private readonly seed: number,
    picture?: BodyLook,
  ) {
    this.rig = buildRig(height, refereeKit(seed), picture);
    this.root = this.rig.root;
    this.hipY = this.rig.dims.hipY;
    for (const g of refereeGear(this.rig)) this.rig.bones[g.bone].add(g.mesh);
    this.walk = new RefereeWalk(B_.stance * height);
    const shape = (s: number): Shape => ({
      w: new THREE.Vector3(HANG.w[0] * s, HANG.w[1], HANG.w[2]),
      fore: new THREE.Vector3(HANG.fore[0] * s, HANG.fore[1], HANG.fore[2]),
      palm: new THREE.Vector3(HANG.palm[0] * s, HANG.palm[1], HANG.palm[2]),
      pole: new THREE.Vector3(HANG.pole[0] * s, HANG.pole[1], HANG.pole[2]),
      bend: [...HANDS.loose.bend],
      thumb: HANDS.loose.thumb,
      spread: HANDS.loose.spread,
    });
    const arm = (s: number): Arm => ({
      now: shape(s),
      from: shape(s),
      v: new THREE.Vector3(),
      v0: new THREE.Vector3(),
      key: 'hang',
      t: 1,
      dur: 0,
    });
    this.arms = [arm(-1), arm(1)];
  }

  place(s: Spot): void {
    this.walk.place(s);
    this.yaw = s.yaw;
    this.acc.x = this.acc.z = this.was.x = this.was.z = 0;
  }

  /** the whole body, this frame: the steps to `goal`, the trunk as `bearing` has it, the arms (left, right) as wished */
  update(dt: number, t: number, goal: Spot, brisk: number, bearing: Bearing, want: readonly [ArmWish | null, ArmWish | null]): void {
    const { rig, walk } = this;
    rig.mesh.frustumCulled = rig.mesh.userData.drawn === true;
    if (dt > 0) walk.update(dt, goal, brisk);
    this.pos.set(walk.x, 0, walk.z);
    this.root.position.set(walk.x, this.floor, walk.z);
    this.root.rotation.y = this.yaw;
    this.trunk(dt, t, bearing);
    this.legs();
    this.lookThere(dt, bearing.nod);
    for (const i of [0, 1] as const) this.arm(i, want[i], dt);
    this.root.updateMatrixWorld(true);
  }

  /** the way the chest faces */
  get chestYaw(): number {
    return this.yaw + wrapAngle(this.walk.yaw - this.yaw) * B_.chestFollows + this.turn;
  }

  /** world way to the frame of a body that faces `yaw`: out to the right, and ahead */
  private frame(yaw: number): void {
    _side.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _fwd.crossVectors(UP, _side);
  }

  private trunk(dt: number, t: number, want: Bearing): void {
    const { rig, walk } = this;
    const B = rig.bones;
    const H = this.height;
    if (dt > 1e-4) {
      // the body leans into a start and back out of a stop
      const k = damp(B_.leanRate, dt);
      this.acc.x = lerp(this.acc.x, (walk.vx - this.was.x) / dt, k);
      this.acc.z = lerp(this.acc.z, (walk.vz - this.was.z) / dt, k);
      this.was.x = walk.vx;
      this.was.z = walk.vz;
      this.ready = lerp(this.ready, want.ready, damp(4, dt));
      this.still = lerp(this.still, walk.standing ? 1 : 0, damp(walk.standing ? 2.5 : 8, dt));
      this.turn = lerp(this.turn, want.turn, damp(6, dt));
    }
    const hips = wrapAngle(walk.yaw - this.yaw);
    const chest = hips * B_.chestFollows + this.turn;
    // standing, the weight goes from one foot to the other and back, never in time
    const ph = this.seed * 2.1;
    const sway = (Math.sin(t * 0.55 + ph) * 0.65 + Math.sin(t * 0.23 + ph * 2.7) * 0.5) * this.still;
    const breath = Math.sin(t * 1.5 + ph);
    this.frame(this.chestYaw);
    const a = clamp((this.acc.x * _fwd.x + this.acc.z * _fwd.z) * B_.lean, -0.12, 0.12);
    const b = clamp((this.acc.x * _side.x + this.acc.z * _side.z) * B_.lean, -0.12, 0.12);
    // the free side of the pelvis drops as its foot is in the air
    const swing = walk.swinging;
    const hang = swing < 0 ? 0 : Math.sin(Math.PI * walk.swing) * B_.hipDrop * (swing === 0 ? 1 : -1);
    B.hips.rotation.set(-this.ready * 0.06, hips, hang + sway * 0.02, 'YXZ');
    const half = (chest - hips) / 2;
    B.spine.rotation.set(-0.03 - a - this.ready * 0.08 + want.blow * 0.02, half, -b * 0.6 - hang * 0.7 - sway * 0.025, 'YXZ');
    B.chest.rotation.set(-0.02 + breath * 0.008 + want.blow * 0.045, half, -b * 0.4 - hang * 0.3 - sway * 0.01, 'YXZ');
    // the hips as high as the leg under them lets them be: lowest with the feet apart, highest over the standing one
    const d = rig.dims;
    const L = (d.thigh + d.shin) * B_.straight;
    const top = d.hipY - (B_.drop + this.ready * B_.readyDrop) * H;
    let y = top;
    this.frame(walk.yaw);
    for (const i of [0, 1] as const) {
      const f = walk.feet[i];
      const s = i === 0 ? -1 : 1;
      const x = walk.x + _side.x * s * d.hipJointX;
      const z = walk.z + _side.z * s * d.hipJointX;
      const off = Math.hypot(f.x - x, f.z - z);
      const on = i === swing ? smoothstep(0.35, 1, walk.swing) : 1;
      // (the foot behind comes up on its toes: it holds the hips down less)
      const behind = (f.x - x) * walk.vx + (f.z - z) * walk.vz < 0 && walk.speed > 0.3;
      const leg = L * (behind ? 1.09 : 1);
      const high = d.ankleY + Math.sqrt(Math.max(0.01, leg * leg - off * off)) + d.hipY - d.hipJointY;
      y = Math.min(y, lerp(top, high, on));
    }
    this.hipY = dt > 0 ? lerp(this.hipY, y, damp(B_.hipRate, dt)) : y;
    const out = sway * B_.sway * H;
    B.hips.position.set(out, this.hipY, this.ready * 0.02 * H);
    for (const n of ['clavL', 'clavR'] as const) B[n].rotation.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
  }

  private legs(): void {
    const { rig, walk } = this;
    const B = rig.bones;
    const d = rig.dims;
    const L = (d.thigh + d.shin) * 0.998;
    const toe = d.footLen - d.heel;
    for (const i of [0, 1] as const) {
      const s = i === 0 ? 'L' : 'R';
      const f = walk.feet[i];
      const thigh = B[`thigh${s}`];
      const shin = B[`shin${s}`];
      const foot = B[`foot${s}`];
      thigh.quaternion.identity();
      shin.quaternion.identity();
      foot.quaternion.identity();
      thigh.updateMatrixWorld(true);
      thigh.getWorldPosition(_hip);
      // on the floor, a foot the body has gone past rolls up onto its toes, no further than the leg needs; the toes stay
      let pitch = f.pitch;
      const ankle = (p: number) => {
        const up = p > 0 ? toe * Math.sin(p) : d.heel * Math.sin(-p);
        const on = p > 0 && i !== walk.swinging ? toe * (1 - Math.cos(p)) : 0;
        return _w.set(f.x - Math.sin(f.yaw) * on, this.floor + d.ankleY + f.up + up, f.z - Math.cos(f.yaw) * on);
      };
      if (i !== walk.swinging) while (pitch < B_.tiptoe && ankle(pitch).distanceTo(_hip) > L) pitch += 0.02;
      const at = ankle(pitch);
      const yaw = f.yaw + wrapAngle(walk.yaw - f.yaw) * 0.4;
      // (the knee goes the way of the toes, a little out)
      const out = (i === 0 ? -1 : 1) * 0.18;
      _pole.set(-Math.sin(yaw) + Math.cos(yaw) * out, 0.05, -Math.cos(yaw) - Math.sin(yaw) * out);
      twoBoneIK(thigh, shin, foot.position, at, _pole);
      setWorldQuat(foot, _q.setFromEuler(_e.set(-pitch, f.yaw, 0, 'YXZ')));
    }
  }

  /** the head turns to what the eyes are on, on the neck first: quickly, and without a jerk */
  private lookThere(dt: number, nod: number): void {
    const B = this.rig.bones;
    const h = this.head;
    B.neck.quaternion.identity();
    B.head.quaternion.identity();
    B.chest.getWorldQuaternion(_q).invert();
    B.head.getWorldPosition(_w);
    _w.y += 0.046 * this.height;
    _w.subVectors(this.look, _w).applyQuaternion(_q);
    const yaw = clamp(Math.atan2(-_w.x, -_w.z), -B_.headTurn, B_.headTurn);
    const pitch = clamp(Math.atan2(_w.y, Math.hypot(_w.x, _w.z)), -0.9, 0.9) - nod * 0.22;
    const step = Math.min(dt, 1 / 30);
    const R = B_.headRate;
    h.yawV += ((yaw - h.yaw) * R * R - 2 * R * h.yawV) * step;
    h.pitchV += ((pitch - h.pitch) * R * R - 2 * R * h.pitchV) * step;
    h.yaw += h.yawV * step;
    h.pitch += h.pitchV * step;
    B.neck.rotation.set(h.pitch * 0.4, h.yaw * 0.4, 0, 'YXZ');
    B.head.rotation.set(h.pitch * 0.6, h.yaw * 0.6, 0, 'YXZ');
    B.neck.updateMatrixWorld(true);
  }

  /** where a point in the world is from this arm's shoulder, in the chest's frame and body heights: a hand that holds on to something */
  private hold(i: 0 | 1, at: THREE.Vector3): readonly [number, number, number] {
    const s = i === 0 ? -1 : 1;
    this.rig.bones[i === 0 ? 'upperArmL' : 'upperArmR'].getWorldPosition(_hip);
    _w.subVectors(at, _hip).divideScalar(this.height);
    return [_w.dot(_side) * s, _w.y, _w.dot(_fwd)];
  }

  private arm(i: 0 | 1, wish: ArmWish | null, dt: number): void {
    const arm = this.arms[i];
    const s = i === 0 ? -1 : 1;
    const { now, from } = arm;
    const key = wish?.key ?? 'hang';
    const want = wish?.pose ?? HANG;
    this.frame(this.chestYaw);
    const w = want.at ? this.hold(i, want.at) : want.w;
    const target: Record<Joint, readonly [number, number, number]> = { w, fore: want.fore, palm: want.palm, pole: want.pole };
    if (key !== arm.key) {
      arm.key = key;
      for (const j of JOINTS) from[j].copy(now[j]);
      from.bend = [...now.bend];
      from.thumb = now.thumb;
      from.spread = now.spread;
      arm.v0.copy(arm.v);
      arm.t = 0;
      // (as long as its way round the shoulder is, not as the straight line)
      _w.set(w[0] * s, w[1], w[2]);
      arm.dur = A.time + A.reach * Math.hypot((_w.angleTo(now.w) * (_w.length() + now.w.length())) / 2, _w.length() - now.w.length());
      if (key === 'hang') arm.dur *= A.down;
    }
    arm.t += dt;
    const u = arm.dur > 0 ? clamp01(arm.t / arm.dur) : 1;
    const e = reach(u);
    // (the hand opens and turns a moment after the arm has set off, and is the last to arrive)
    const h = arm.dur > 0 ? reach(clamp01((arm.t - A.lag) / arm.dur)) : 1;
    const before = _pole.copy(now.w);
    for (const j of JOINTS) {
      const [x, y, z] = target[j];
      const k = j === 'w' || j === 'pole' ? e : h;
      if (j === 'palm' || j === 'pole') now[j].lerpVectors(from[j], _w.set(x * s, y, z), k);
      else arc(now[j], from[j], _w.set(x * s, y, z), k, s);
    }
    // (an arm already moving goes on as it was going, and bends round into the new move)
    if (u < 1) now.w.addScaledVector(arm.v0, arm.t * (1 - u) ** 3);
    else if (arm.t < arm.dur + 0.6 && key !== 'hang') {
      // it stops, and gives a little
      const a = arm.t - arm.dur;
      now.w.y += A.give * Math.sin(a * 22) * Math.exp(-a * 11);
    }
    if (dt > 1e-4) arm.v.subVectors(now.w, before).divideScalar(dt).clampLength(0, 2);
    // the arms swing with the steps, each against its own leg
    _w.copy(now.w);
    const hung = key === 'hang' ? e : 1 - e;
    const r = this.walk.reachOf(i);
    const swing = (hung * A.swing) / this.height;
    _w.x -= (r.x * _side.x + r.z * _side.z) * swing;
    _w.z -= (r.x * _fwd.x + r.z * _fwd.z) * swing;
    if (_w.x * s < A.clear) _w.x = lerp(_w.x, A.clear * s, hung);
    const hand = HANDS[want.hand];
    for (const n of FINGERS.keys()) now.bend[n] = lerp(from.bend[n], hand.bend[n], h);
    now.thumb = lerp(from.thumb, hand.thumb, h);
    now.spread = lerp(from.spread, hand.spread, h);
    this.pose(i, now, _w);
  }

  private pose(i: 0 | 1, arm: Shape, w: THREE.Vector3): void {
    const s = i === 0 ? -1 : 1;
    const B = this.rig.bones;
    const L = i === 0 ? 'L' : 'R';
    const upper = B[`upperArm${L}`];
    const lower = B[`lowerArm${L}` as BoneName];
    const hand = B[`hand${L}`];
    for (const b of [upper, lower, hand]) b.quaternion.identity();
    // the shoulder goes up with the arm
    const clav = B[`clav${L}`];
    clav.rotation.z = s * A.shrug * smoothstep(-0.1, 0.33, w.y);
    clav.updateMatrixWorld(true);
    const body = (v: THREE.Vector3, o: THREE.Vector3) =>
      o.set(0, 0, 0).addScaledVector(_side, v.x).addScaledVector(UP, v.y).addScaledVector(_fwd, v.z);
    const wrist = body(w, _hip).multiplyScalar(this.height).add(upper.getWorldPosition(_palm));
    twoBoneIK(upper, lower, hand.position, wrist, body(arm.pole, _pole));
    // (the hand's thin axis is the palm's normal, as in `AthleteView`)
    orientBone(hand, body(arm.fore, _fore), body(arm.palm, _palm).multiplyScalar(-s));
    B[`fingers${L}`].rotation.set(0, 0, 0);
    FINGERS.forEach((f, n) => {
      B[`${f.name}${L}`].rotation.set(arm.spread * f.fan, 0, -s * arm.bend[n] * CLOSED.knuckle);
      B[`${f.name}Tip${L}`].rotation.set(0, 0, -s * arm.bend[n] * CLOSED.mid);
    });
    const over = arm.thumb * CLOSED.thumb;
    B[`thumb${L}`].rotation.set(0, s * over * 0.5, 0);
    B[`thumbTip${L}`].rotation.set(0, s * over, -s * over * 0.5);
  }

  dispose(): void {
    this.rig.dispose();
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _mid = new THREE.Vector3();

/**
 * From `a` to `b` round the joint both hang from, not through it: the way turns as the length changes. A
 * long way round goes out to the side and in front, where an arm has room.
 */
function arc(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, k: number, side: number): void {
  const la = a.length() || 1e-6;
  const lb = b.length() || 1e-6;
  _a.copy(a).divideScalar(la);
  _b.copy(b).divideScalar(lb);
  const far = (1 - _a.dot(_b)) / 2;
  _mid.addVectors(_a, _b).addScaledVector(_w2.set(0.55 * side, 0, 0.85), far * 1.2);
  _mid.normalize();
  out
    .copy(_a)
    .multiplyScalar((1 - k) * (1 - k))
    .addScaledVector(_mid, 2 * k * (1 - k))
    .addScaledVector(_b, k * k)
    .normalize()
    .multiplyScalar(lerp(la, lb, k));
}
const _w2 = new THREE.Vector3();
