import * as THREE from 'three';
import { BALL, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { FINGER_END, FINGERS, THUMB_END, thumbPath } from '../src/character/hand';
import { makeKit } from '../src/character/kits';
import { dirFromYaw, rightFromYaw, wrapAngle } from '../src/core/mathx';
import { HANDS_FWD, HANDS_UP, setHop } from '../src/game/setJump';

// A setter under a pass, setting it, with the body posed every frame: the scenes of setterBody.test.ts.

const DT = 1 / SIM.hz;
const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** the setter's spot, facing the left antenna (the home side's setter faces -x) */
export const SPOT = { x: 1.1, z: 0.65, yaw: Math.PI / 2 };
/**
 * where a one-hand set meets the ball, from the feet: this far (m) to the net side and in front, this
 * many heights up (where the AI's jump set met a pass 6 cm over the tape: oneHandSet.test.ts)
 */
export const ONE_HAND = { side: 0.28, fwd: 0.13, up: 1.17 };

/** the ball's velocity off the hands, for the setter at SPOT (world) */
export const OUT = {
  /** a high ball to the outside, 5 m away */
  front: new THREE.Vector3(-4.4, 6.3, -0.1),
  /** a back set to the opposite, 3 m behind */
  back: new THREE.Vector3(3.2, 6.1, -0.1),
  /** a quick to the middle, a metre in front, there in 0.3 s */
  quick: new THREE.Vector3(-3.3, 4.5, -0.6),
  /** a bic: the back-row quick, met 1.5 m along and 2.25 m off the net, so 50 degrees off the way the setter faces */
  bic: new THREE.Vector3(-1.64, 5.5, 1.93),
  /** a back bic: just behind the setter's back and off the net */
  backBic: new THREE.Vector3(0.89, 5.5, 1.93),
  /** a dump: over the net beside the setter, flat */
  dump: new THREE.Vector3(-0.8, 1.2, -4.2),
  /** a D ball: behind, and off the net, to the back-row opposite */
  d: new THREE.Vector3(2.6, 6, 1.7),
};

export interface Frame {
  /** time from the touch (s) */
  t: number;
  wristL: THREE.Vector3;
  wristR: THREE.Vector3;
  /** the knuckle line of each hand */
  handL: THREE.Vector3;
  handR: THREE.Vector3;
  elbowL: THREE.Vector3;
  elbowR: THREE.Vector3;
  shoulderL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  head: THREE.Vector3;
  eye: THREE.Vector3;
  hips: THREE.Vector3;
  chestUp: THREE.Vector3;
  ankleL: THREE.Vector3;
  ankleR: THREE.Vector3;
  kneeL: THREE.Vector3;
  kneeR: THREE.Vector3;
  hipL: THREE.Vector3;
  hipR: THREE.Vector3;
  /** how far up (rad) the face is tipped */
  faceUp: number;
  /** which way each palm faces */
  palmL: THREE.Vector3;
  palmR: THREE.Vector3;
  /** each thumb, from its root to the tip of its first bone's child */
  thumbL: THREE.Vector3;
  thumbR: THREE.Vector3;
  /** the tip of each finger and thumb, left hand and right */
  tipsL: Tips;
  tipsR: Tips;
  /** the way (rad from the setter's own facing, + to the left) the hips, the chest and each foot point */
  hipsYaw: number;
  chestYaw: number;
  footYawL: number;
  footYawR: number;
  /** the ball's centre */
  ball: THREE.Vector3;
  /** every bone's rotation, to compare two runs */
  pose: number[];
}

export type Tips = Record<'index' | 'middle' | 'ring' | 'little' | 'thumb', THREE.Vector3>;

export interface SetOpts {
  out: THREE.Vector3;
  /** your own set: the ball is caught, loads in the hands (TIMING.setLoad) and is pushed */
  absorb?: boolean;
  /** standing about this long before the pass is followed (moves the moment the set happens) */
  before?: number;
  /** how long after the touch to keep posing (s) */
  after?: number;
  /** the athlete's id (each setter has their own habits: the same id is the same setter) */
  id?: number;
  /** a late set: started on the step it is played (a setter who got there late), never seen before the touch */
  late?: boolean;
  /** a second set started this long (s) after the touch, while the first one's arms are still coming down */
  again?: number;
  /** a one-hand set (a ball over the net): the net hand meets it above the net shoulder, a push in front or a flick back */
  oneHand?: 'front' | 'back' | 'dump';
  /** the setter sees the pass coming from far off (as in the game: `AthleteView.flight`), so the body gets ready for it. The pass is watched for 1.2 s */
  sees?: boolean;
  /** a jump set: met at the top of the hop the game plans for it */
  jump?: boolean;
  /** the picture is drawn this many times a second (the simulation's rate when not given) */
  fps?: number;
  /** it was to be a one-hand set, and at the touch it is played with both hands after all */
  both?: boolean;
}

/**
 * A setter standing on the spot under a pass dropping onto the hands (the ball followed for its
 * last 0.7 s), set the way the AI sets (the ball leaves at once) or the way you do (caught, held,
 * pushed). Returns the frames, each with its time from the touch.
 */
export function runSet(opts: SetOpts): { frames: Frame[]; a: Athlete; v: AthleteView } {
  const a = new Athlete('S', 1);
  // (an id of its own: the same setter in every run, so two runs can be compared)
  Object.defineProperty(a, 'id', { value: opts.id ?? 7 });
  a.place(SPOT.x, SPOT.z, SPOT.yaw);
  const v = new AthleteView(a, makeKit(0, false, 1));
  let t = 0;
  let steps = 0;
  const each = Math.round(SIM.hz / (opts.fps ?? SIM.hz));
  const step = () => {
    t += DT;
    a.step(DT, t);
    a.interpolate(1);
    if (++steps % each === 0) v.update(DT * each, t);
  };
  for (let i = 0; i < Math.round(((opts.before ?? 0) + 0.4) * SIM.hz); i++) step();
  const f = dirFromYaw(a.yaw);
  const r = rightFromYaw(a.yaw);
  // (one hand: up beside the net shoulder, the right one facing the left pin)
  const zone =
    opts.oneHand && opts.oneHand !== 'dump'
      ? new THREE.Vector3(
          a.pos.x + r.x * ONE_HAND.side + f.x * ONE_HAND.fwd,
          a.height * ONE_HAND.up,
          a.pos.z + r.z * ONE_HAND.side + f.z * ONE_HAND.fwd,
        )
      : new THREE.Vector3(a.pos.x + f.x * HANDS_FWD, a.height + HANDS_UP, a.pos.z + f.z * HANDS_FWD);
  v.setZone = zone;
  // (a jump set: the hop the game plans, so that the ball is met at the top of it)
  const hop = opts.jump ? setHop(a, 0) : null;
  if (hop) zone.y += hop.feetY;
  const ball = new THREE.Vector3();
  const vel = new THREE.Vector3();
  // a pass from the back court: it comes in at 2 m/s towards the net and drops onto the hands
  const vIn = { x: 0, z: -2, y0: -2.5 };
  const B = v.rig.bones;
  const frames: Frame[] = [];
  const sample = (tt: number) => {
    const palm = (side: 'L' | 'R') => {
      const q = B[`hand${side}`].getWorldQuaternion(new THREE.Quaternion());
      // the hand's thin axis (local x) is the palm normal: +x = -palm for the right hand, +palm for the left
      return new THREE.Vector3(side === 'R' ? -1 : 1, 0, 0).applyQuaternion(q);
    };
    const thumb = (side: 'L' | 'R') =>
      world(B[`thumbTip${side}`])
        .sub(world(B[`thumb${side}`]))
        .normalize();
    const yawOf = (b: 'hips' | 'chest' | 'footL' | 'footR') => {
      const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(B[b].getWorldQuaternion(new THREE.Quaternion()));
      return wrapAngle(Math.atan2(-ahead.x, -ahead.z) - SPOT.yaw);
    };
    const tips = (side: 'L' | 'R'): Tips => {
      const H = a.height;
      const out = {} as Tips;
      // (past its end joint: hand.ts)
      for (const fi of FINGERS)
        out[fi.name] = B[`${fi.name}End${side}`].localToWorld(new THREE.Vector3(0, -(1 - FINGER_END) * fi.len * H, 0));
      const tp = thumbPath(side === 'R' ? 1 : -1);
      const e = tp[tp.length - 1].p;
      const j = tp[THUMB_END].p;
      out.thumb = B[`thumbEnd${side}`].localToWorld(new THREE.Vector3((e[0] - j[0]) * H, (e[1] - j[1]) * H, (e[2] - j[2]) * H));
      return out;
    };
    const pose: number[] = [];
    v.root.traverse((o) => pose.push(o.quaternion.x, o.quaternion.y, o.quaternion.z, o.position.x, o.position.y, o.position.z));
    frames.push({
      t: tt,
      wristL: world(B.handL),
      wristR: world(B.handR),
      handL: world(B.fingersL),
      handR: world(B.fingersR),
      elbowL: world(B.lowerArmL),
      elbowR: world(B.lowerArmR),
      shoulderL: world(B.upperArmL),
      shoulderR: world(B.upperArmR),
      head: world(B.head),
      eye: v.eyePos.clone(),
      hips: world(B.hips),
      chestUp: new THREE.Vector3(0, 1, 0).applyQuaternion(B.chest.getWorldQuaternion(new THREE.Quaternion())),
      kneeL: world(B.shinL),
      kneeR: world(B.shinR),
      hipL: world(B.thighL),
      hipR: world(B.thighR),
      faceUp: Math.asin(new THREE.Vector3(0, 0, -1).applyQuaternion(B.head.getWorldQuaternion(new THREE.Quaternion())).y),
      ankleL: world(B.footL),
      ankleR: world(B.footR),
      palmL: palm('L'),
      palmR: palm('R'),
      thumbL: thumb('L'),
      thumbR: thumb('R'),
      tipsL: tips('L'),
      tipsR: tips('R'),
      hipsYaw: yawOf('hips'),
      chestYaw: yawOf('chest'),
      footYawL: yawOf('footL'),
      footYawR: yawOf('footR'),
      ball: ball.clone(),
      pose,
    });
  };
  // the AI's set: the action starts 0.4 s before the ball reaches the hands (SetterBrain)
  let act: ReturnType<Athlete['startAction']> | null = null;
  const lead = opts.sees ? 1.2 : 0.7;
  if (opts.sees) {
    a.role = 'S';
    const t0 = t + lead;
    const posAt = (at: number, out: { x: number; y: number; z: number }) => {
      const tau = t0 - at;
      out.x = zone.x - vIn.x * tau;
      out.y = zone.y - vIn.y0 * tau + 0.5 * BALL.gravity * tau * tau;
      out.z = zone.z - vIn.z * tau;
      return out;
    };
    v.flight = { descendThrough: () => t0, posAt } as unknown as AthleteView['flight'];
  }
  for (let tau = lead; tau > DT / 2; tau -= DT) {
    if (hop && a.state === 'ground' && tau <= hop.lead) a.hop(hop.H);
    ball.set(zone.x - vIn.x * tau, zone.y - vIn.y0 * tau + 0.5 * BALL.gravity * tau * tau, zone.z - vIn.z * tau);
    vel.set(vIn.x, vIn.y0 - BALL.gravity * tau, vIn.z);
    if (!act && !opts.late && tau <= 0.4 + 1e-9) {
      act = a.startAction('set', t);
      act.oneHand = opts.oneHand;
    }
    a.ballPos = ball;
    a.ballVel = vel;
    a.lookAt.copy(ball);
    step();
    sample(-tau + DT);
  }
  if (!act) {
    act = a.startAction('set', t);
    act.oneHand = opts.oneHand;
  }
  // the ball reaches the hands
  ball.copy(zone);
  let tc = t;
  if (opts.absorb) {
    // caught: it loads in the hands for TIMING.setLoad, giving with them at TIMING.setAbsorbSpeed
    act.absorbing = true;
    act.arriveT = t;
    // (the setter knows who they are setting: the simulation says where, `Action.sendTo`)
    act.sendTo = { x: zone.x + opts.out.x, z: zone.z + opts.out.z };
    for (let i = 0; i < Math.round(0.15 * SIM.hz); i++) {
      ball.y -= 0.6 * DT;
      vel.set(0, -0.6, 0);
      a.ballPos = ball;
      a.ballVel = vel;
      step();
      sample(t - tc);
    }
    act.absorbing = false;
    tc = t;
    for (const fr of frames) fr.t -= tc - act.arriveT;
  }
  act.resolved = true;
  if (opts.both) act.oneHand = undefined;
  act.held = false;
  act.contactT = t;
  act.contactPoint.copy(ball);
  act.airborne = !a.grounded;
  const from = ball.clone();
  const end = opts.after ?? 0.7;
  let second = false;
  for (let ts = DT; ts < end; ts += DT) {
    ball.set(from.x + opts.out.x * ts, from.y + opts.out.y * ts - 0.5 * BALL.gravity * ts * ts, from.z + opts.out.z * ts);
    vel.set(opts.out.x, opts.out.y - BALL.gravity * ts, opts.out.z);
    a.ballPos = ball;
    a.ballVel = vel;
    a.lookAt.copy(ball);
    // the setter's action ends 0.4 s after the touch (SetterBrain)
    if (a.action && ts > 0.4 && !second) a.endAction();
    if (opts.again !== undefined && !second && ts >= opts.again) {
      a.startAction('set', t);
      second = true;
    }
    step();
    sample(ts);
  }
  return { frames, a, v };
}

/** the frame nearest `t` s from the touch */
export const at = (frames: Frame[], t: number) => frames.reduce((b, f) => (Math.abs(f.t - t) < Math.abs(b.t - t) ? f : b));
/** angle at the elbow (rad): pi is a straight arm */
export const elbowAngle = (sh: THREE.Vector3, el: THREE.Vector3, wr: THREE.Vector3) =>
  sh.clone().sub(el).normalize().angleTo(wr.clone().sub(el).normalize());
/** a world vector in the setter's own frame: forward (towards the target), up, right */
export const local = (v: THREE.Vector3) => {
  const f = dirFromYaw(SPOT.yaw);
  const r = rightFromYaw(SPOT.yaw);
  return { fwd: v.dot(f), up: v.y, right: v.dot(r) };
};
