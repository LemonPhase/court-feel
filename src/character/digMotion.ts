import * as THREE from 'three';
import { BALL, CHARACTER, CONTACT, PLAYER } from '../config';
import { clamp, clamp01, lerp, smooth01, smoothstep } from '../core/mathx';
import { comesAt, type DigFall } from '../game/digForm';
import type { RigDims } from '../game/proportions';
import { curve } from './diveMotion';
import type { PassFoot, PassPose } from './passMotion';

/**
 * A dig that is not on the platform, and how a defender goes out of any hard one, as the body shows
 * them (`CHARACTER.dig`). Pure, like passMotion.ts, which asks: only what is drawn (docs/adr/0008). Which way
 * a ball is dug, and whether the digger goes down, is the simulation's (digForm.ts).
 *
 * Two things live here:
 *  - the bodies that get behind a hard ball above the platform: upright with the head behind the open hands, in front of
 *    the chest or the face or beside the shoulder, or sat under one bent arm beside the chest (a chicken wing). Each is worked out from
 *    where the ball is, like the platform's. Which of them it is, is one or the other (digForm.ts): there is no arm between two of them;
 *  - the ways out of a hard dig: over the leg he reached with, back on the heels, forward over a low one.
 *    Each is two rows of poses, one for a body that saves itself and one for a body that goes to the
 *    floor: from `PLAYER.digFall.down` up it is the second. Nobody hangs in between.
 *
 * Everything is in the body's own frame, from the spot it stands on: x to its right, y up, z ahead.
 */

type V = THREE.Vector3;
const D = CHARACTER.dig;

/** 0..1 each: how much of the ball is played off one bent arm (`side`: 1 the right, -1 the left) and off the open hands (none: the platform) */
export interface HighForm {
  wing: number;
  hands: number;
  side: 1 | -1;
}

type P3 = { x: number; y: number; z: number };

/**
 * How long until a ball at `p` going at `v` is nearest the arms of a defender at `at`, facing `yaw`, of `height` m, that go
 * up to it over their platform (s; -1: it is not a ball for that, or out of their reach): into `out`, where it will
 * be then. The arms are `CONTACT.highDig.ahead` of the body and as far to a side as `side`; a ball across the body is
 * nearest to them well before it is level with them. (Gravity only: it is there in a moment)
 */
export function highMeet(p: P3, v: P3, at: P3, yaw: number, height: number, out: P3): number {
  const K = CONTACT.highDig;
  if (!comesAt(v)) return -1;
  const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
  let side = 0;
  let t = 0;
  for (let i = 0; i < 3; i++) {
    const ax = at.x + fx * K.ahead - fz * side;
    const az = at.z + fz * K.ahead + fx * side;
    t = ((ax - p.x) * v.x + (az - p.z) * v.z) / (v.x * v.x + v.z * v.z);
    out.x = p.x + v.x * t;
    out.z = p.z + v.z * t;
    if (i < 2) side = clamp((out.x - at.x) * -fz + (out.z - at.z) * fx, -K.side, K.side);
    else if (Math.hypot(out.x - ax, out.z - az) > CONTACT.passRadius + CONTACT.digLunge) return -1;
  }
  if (t < 0) return -1;
  out.y = p.y + v.y * t - 0.5 * BALL.gravity * t * t;
  const up = (out.y - at.y) / height;
  return up > K.from && up < K.top ? t : -1;
}

/** the body behind a high ball, into `out`, which has the platform's for the same ball: as much of each as `f` has */
export function solveHigh(ball: V, d: RigDims, f: HighForm, eyes: boolean, out: PassPose): void {
  const H = d.H;
  const h = ball.y / H;
  const mix = (w: number, drop: number, lat: number, fwd: number, lean: number, tip: number, yaw: number) => {
    if (w <= 0) return;
    out.drop = lerp(out.drop, drop * H, w);
    out.lat = lerp(out.lat, lat, w);
    out.fwd = lerp(out.fwd, fwd * H, w);
    out.lean = lerp(out.lean, lean, w);
    out.tip = lerp(out.tip, tip, w);
    out.roll = lerp(out.roll, tip, w);
    out.yaw = lerp(out.yaw, yaw, w);
  };
  // (shares of what is left, so that the two and the platform add up to one)
  const N = D.hands;
  if (f.wing > 0) {
    // the shoulder goes where the arm needs it: an upper arm from an elbow that is under the ball
    const W = D.wing;
    const s = f.side;
    const tip = eyes ? 0 : W.tip;
    const shoulder = (d.hipY + d.spineY + d.spineLen + d.clavY) / H;
    const elbow = underWing(_e.copy(ball), _n.set(0, 1, W.face).normalize(), _f.set(-s, 0, -0.2).normalize(), d);
    // (`out` of the upper arm's length goes to the side: the rest is as far ahead as it gets, the hips go the rest of the way)
    const arm = d.upperArm / H;
    const under = shoulder + (tip * d.shoulderX) / H - elbow.y / H;
    // (he stays up: for a lower ball the elbow hangs lower, not the hips)
    const drop = clamp(under - W.hang, W.drops[0], W.drops[1]);
    const level = Math.sqrt(arm ** 2 - clamp(under - drop, -arm, arm) ** 2);
    const across = W.out * level;
    const fwd = elbow.z / H - Math.sqrt(level ** 2 - across ** 2);
    const over = (s * elbow.x) / H - across - (d.shoulderX * Math.cos(W.turn)) / H + tip * ((d.spineLen + d.clavY) / H);
    mix(f.wing, drop, s * clamp(over, 0, W.most) * H, clamp(fwd, W.fwd[0], W.fwd[1]), 0, s * tip, s * W.turn);
  }
  const turn = Math.atan2(ball.x, Math.max(0.15, ball.z));
  const rest = 1 - f.wing;
  if (rest <= 1e-3) return;
  // the head goes to the ball, whichever side it comes by: the hips most of the way, the chest over them after it
  const lat = ball.x * N.slide;
  const tip = clamp((lat - ball.x) / ((d.spineLen + d.clavY) * 1.5), -N.tip, N.tip);
  mix(
    f.hands / rest,
    clamp(N.at - h, N.drops[0], N.drops[1]),
    lat,
    N.fwd,
    eyes ? 0 : N.lean,
    tip,
    -clamp(turn * N.turn, -N.turnMax, N.turnMax),
  );
}

const [_e, _n, _f, _g] = Array.from({ length: 4 }, () => new THREE.Vector3());

/** the elbow of a wing under a ball at `ball` (into it): `n` the way from the arm to the ball, `fore` from the elbow to the fist */
function underWing(ball: V, n: V, fore: V, d: RigDims): V {
  return ball.addScaledVector(n, -(BALL.radius + CHARACTER.forearmRadius * d.H)).addScaledVector(fore, -D.wing.grip * d.foreArm);
}

/**
 * One bent arm under a ball at `ball` that comes along `vin`, from its `shoulder` and in front of the `chest` (the middle of the shoulders'
 * line), all in the body's frame: into `wrist`, with the elbow (`elbow`), the way the fist points (`fore`) and the palm faces (`palm`: down, to
 * the chest: the ball is on the other side of the arm, and never on the hand). `up`, 0..1: the elbow gone on after the ball, up past the ear,
 * the fist still at the chest
 */
export function wingArm(ball: V, vin: V, shoulder: V, chest: V, d: RigDims, up: number, wrist: V, elbow: V, fore: V, palm: V): void {
  const W = D.wing;
  const n = _n.copy(vin).normalize().multiplyScalar(-W.face);
  n.y = 1;
  n.normalize();
  const on = _g.copy(ball).addScaledVector(n, -(BALL.radius + CHARACTER.forearmRadius * d.H));
  const fist = _f
    .copy(chest)
    .setY(Math.min(chest.y + W.fist[0] * d.H, on.y + W.level * d.H))
    .setZ(chest.z + W.fist[1] * d.H);
  fore.subVectors(fist, on).normalize();
  // the elbow as near to where it should be as the upper arm lets it, and the forearm from there past under the ball
  elbow
    .copy(on)
    .addScaledVector(fore, -W.grip * d.foreArm)
    .sub(shoulder)
    .setLength(d.upperArm)
    .add(shoulder);
  fore
    .multiplyScalar(W.grip * d.foreArm)
    .add(on)
    .sub(elbow)
    .normalize();
  if (up > 0) {
    elbow.y = lerp(elbow.y, shoulder.y + W.lift * d.H, up);
    elbow.sub(shoulder).setLength(d.upperArm).add(shoulder);
    fore.lerp(on.subVectors(fist, elbow).normalize(), up).normalize();
  }
  // (an elbow folds so far and no further: the forearm opens as much as it takes)
  const most = (d.upperArm ** 2 * (1 - W.closed ** 2) + d.foreArm ** 2) / (2 * d.upperArm * d.foreArm);
  const back = on.subVectors(shoulder, elbow).normalize();
  const shut = fore.dot(back);
  if (shut > most)
    fore
      .addScaledVector(back, -shut)
      .setLength(Math.sqrt(1 - most ** 2))
      .addScaledVector(back, most);
  wrist.copy(elbow).addScaledVector(fore, d.foreArm);
  palm.copy(n).negate();
  palm.addScaledVector(fore, -palm.dot(fore)).normalize();
}

/**
 * Where a wrist goes for a high ball, from the ball at `ball` that comes along `vin`, both in the body's
 * frame: into `wrist`, with the way the fingers run (`fore`) and the palm faces (`palm`). `s`: 1 the right arm, -1 the left.
 * An open hand behind the ball: the heel of it low, the fingers up beside the ball, the palm on it
 */
export function handWrist(ball: V, vin: V, d: RigDims, s: number, wrist: V, fore: V, palm: V): void {
  const N = D.hands;
  // from the ball's middle to the palm: on the far side of where it comes from, a little under it, out to the hand's own side
  palm.copy(vin).normalize();
  palm.y = Math.max(palm.y, -0.2) - N.under;
  palm.x += s * N.apart;
  palm.normalize();
  fore.set(-s * N.inward, 1, N.back);
  fore.addScaledVector(palm, -fore.dot(palm)).normalize();
  wrist
    .copy(ball)
    .addScaledVector(palm, BALL.radius + d.palmThick)
    .addScaledVector(fore, -d.palm);
  palm.negate();
}

/** the body on its way out of a dig (body heights and rad; `lat` is from the foot it reached with for a fall to a side, else from the spot) */
export interface FallPose {
  lat: number;
  y: number;
  fwd: number;
  /** the pelvis: tipped forward (negative), over to a side (negative: to the right) and turned (negative: to the right); the trunk's bend on it, forward and back up to its own side */
  pitch: number;
  roll: number;
  yaw: number;
  spine: number;
  bend: number;
  /** 0..1 the hand on that side is on the floor, and the other one */
  near: number;
  far: number;
  /** the side it goes to: 1 the right, -1 the left (0: neither) */
  side: number;
}

type Row = [
  t: number,
  lat: number,
  y: number,
  fwd: number,
  pitch: number,
  roll: number,
  yaw: number,
  spine: number,
  bend: number,
  near: number,
  far: number,
];

interface Fall {
  /** a body that saves itself, and one that goes to the floor */
  save: Row[];
  floor: Row[];
  /** the fall has the body from `on[0]` to `on[1]` s after the touch, and lets go of it from and to these, saved and not */
  on: [number, number];
  off: [save: [number, number], floor: [number, number]];
}

/** to the right (a fall to the left is its mirror image) */
const SIDE: Fall = {
  on: [0.03, 0.24],
  off: [
    [0.5, 0.95],
    [1.08, 1.5],
  ],
  save: [
    [0.1, -0.15, 0.37, 0, -0.42, -0.08, -0.3, -0.24, 0.04, 0, 0],
    [0.22, -0.09, 0.315, 0.02, -0.5, -0.14, -0.38, -0.32, 0.06, 0, 0],
    [0.36, -0.05, 0.285, 0.03, -0.52, -0.16, -0.42, -0.34, 0.1, 0.35, 0],
    [0.48, -0.06, 0.3, 0.03, -0.5, -0.13, -0.4, -0.32, 0.1, 0.25, 0],
    [0.66, -0.09, 0.37, 0.01, -0.36, -0.06, -0.24, -0.24, 0.05, 0, 0],
    [0.9, -0.12, 0.45, 0, -0.2, 0, -0.1, -0.2, 0, 0, 0],
    [1.06, -0.12, 0.47, 0, -0.14, 0, 0, -0.2, 0, 0, 0],
    [1.24, -0.12, 0.48, 0, -0.12, 0, 0, -0.18, 0, 0, 0],
    [1.5, -0.12, 0.49, 0, -0.1, 0, 0, -0.18, 0, 0, 0],
  ],
  floor: [
    [0.1, -0.14, 0.36, 0, -0.46, -0.12, -0.34, -0.26, 0.04, 0, 0],
    [0.22, -0.05, 0.27, 0, -0.56, -0.3, -0.46, -0.32, 0.12, 0.2, 0],
    [0.36, 0.05, 0.165, -0.04, -0.42, -0.5, -0.5, -0.3, 0.26, 1, 0.3],
    [0.48, 0.1, 0.098, -0.08, -0.26, -0.56, -0.46, -0.26, 0.36, 1, 0.5],
    [0.66, 0.11, 0.094, -0.09, -0.18, -0.46, -0.4, -0.26, 0.34, 1, 0.5],
    [0.9, 0.08, 0.125, -0.08, -0.42, -0.34, -0.36, -0.36, 0.24, 1, 0.5],
    [1.06, 0, 0.23, -0.05, -0.58, -0.18, -0.26, -0.38, 0.12, 0.7, 0.2],
    [1.24, -0.08, 0.36, -0.01, -0.44, -0.05, -0.12, -0.3, 0.03, 0, 0],
    [1.5, -0.12, 0.47, 0, -0.16, 0, 0, -0.2, 0, 0, 0],
  ],
};

/**
 * Back from a ball at the chest or the face. Saved, one foot goes back a long step before the weight is over the heels, he comes to
 * rest on it with the trunk upright, and the other foot follows. Or he sits down and rolls back
 */
const BACK: Fall = {
  on: [0.02, 0.2],
  off: [
    [0.62, 1.05],
    [1.12, 1.5],
  ],
  save: [
    [0.08, 0, 0.455, -0.01, 0.02, 0, 0, 0.02, 0, 0, 0],
    [0.2, 0, 0.445, -0.03, 0.07, 0, 0, 0.03, 0, 0, 0],
    [0.32, 0, 0.44, -0.05, 0, 0, 0, -0.06, 0, 0, 0],
    [0.46, 0, 0.445, -0.05, -0.1, 0, 0, -0.14, 0, 0, 0],
    [0.62, 0, 0.455, -0.04, -0.13, 0, 0, -0.17, 0, 0, 0],
    [0.82, 0, 0.47, -0.02, -0.11, 0, 0, -0.18, 0, 0, 0],
    [1.0, 0, 0.48, -0.01, -0.09, 0, 0, -0.18, 0, 0, 0],
    [1.18, 0, 0.485, 0, -0.08, 0, 0, -0.18, 0, 0, 0],
    [1.5, 0, 0.49, 0, -0.08, 0, 0, -0.18, 0, 0, 0],
  ],
  floor: [
    [0.1, 0, 0.43, -0.04, -0.08, 0, 0, -0.12, 0, 0, 0],
    [0.24, 0, 0.345, -0.13, 0.04, 0, 0, -0.12, 0, 0, 0],
    [0.38, 0, 0.185, -0.215, 0.26, 0, 0, -0.18, 0, 0.6, 0.6],
    [0.47, 0, 0.102, -0.25, 0.42, 0, 0, -0.26, 0, 1, 1],
    [0.6, 0, 0.09, -0.28, 0.78, 0, 0, -0.42, 0, 1, 1],
    [0.7, 0, 0.09, -0.275, 0.6, 0, 0, -0.46, 0, 1, 1],
    [0.84, 0, 0.105, -0.24, 0.02, 0, 0, -0.46, 0, 0.7, 0.7],
    [1.0, 0, 0.185, -0.16, -0.46, 0, 0, -0.46, 0, 0, 0],
    [1.18, 0, 0.33, -0.07, -0.56, 0, 0, -0.38, 0, 0, 0],
    [1.5, 0, 0.47, 0, -0.16, 0, 0, -0.2, 0, 0, 0],
  ],
};

/**
 * The step back of one who took the ball with the hands. The ball did not hit him, his weight was only going that way: he stays tall
 * and upright over it, and it is a short one
 */
const BACK_TALL: Fall = {
  ...BACK,
  save: [
    [0.08, 0, 0.485, -0.01, -0.02, 0, 0, -0.02, 0, 0, 0],
    [0.2, 0, 0.468, -0.02, -0.05, 0, 0, -0.05, 0, 0, 0],
    [0.32, 0, 0.462, -0.03, -0.08, 0, 0, -0.09, 0, 0, 0],
    [0.46, 0, 0.466, -0.03, -0.1, 0, 0, -0.13, 0, 0, 0],
    [0.62, 0, 0.474, -0.02, -0.1, 0, 0, -0.16, 0, 0, 0],
    [0.82, 0, 0.482, -0.01, -0.09, 0, 0, -0.18, 0, 0, 0],
    [1.0, 0, 0.485, 0, -0.08, 0, 0, -0.18, 0, 0, 0],
    [1.5, 0, 0.49, 0, -0.08, 0, 0, -0.18, 0, 0, 0],
  ],
};

/** forward, over a ball met low in front: onto a knee and up again, or down onto both knees and the hands */
const FRONT: Fall = {
  on: [0.05, 0.26],
  off: [
    [0.5, 0.95],
    [1.05, 1.5],
  ],
  save: [
    [0.1, 0, 0.34, 0.02, -0.6, 0, 0, -0.32, 0, 0, 0],
    [0.24, 0, 0.29, 0.06, -0.62, 0, 0, -0.34, 0, 0, 0],
    [0.38, 0, 0.27, 0.08, -0.58, 0, 0, -0.32, 0, 0, 0],
    [0.5, 0, 0.29, 0.07, -0.5, 0, 0, -0.28, 0, 0, 0],
    [0.7, 0, 0.38, 0.04, -0.32, 0, 0, -0.24, 0, 0, 0],
    [0.9, 0, 0.45, 0.01, -0.18, 0, 0, -0.2, 0, 0, 0],
    [1.06, 0, 0.47, 0, -0.14, 0, 0, -0.2, 0, 0, 0],
    [1.24, 0, 0.48, 0, -0.12, 0, 0, -0.18, 0, 0, 0],
    [1.5, 0, 0.49, 0, -0.1, 0, 0, -0.18, 0, 0, 0],
  ],
  floor: [
    [0.1, 0, 0.33, 0.03, -0.72, 0, 0, -0.34, 0, 0, 0],
    [0.24, 0, 0.275, 0.1, -0.95, 0, 0, -0.32, 0, 0.5, 0.5],
    [0.38, 0, 0.25, 0.14, -1.12, 0, 0, -0.22, 0, 1, 1],
    [0.5, 0, 0.245, 0.15, -1.16, 0, 0, -0.16, 0, 1, 1],
    [0.7, 0, 0.255, 0.14, -1.08, 0, 0, -0.18, 0, 1, 1],
    [0.9, 0, 0.29, 0.1, -0.86, 0, 0, -0.3, 0, 0.6, 0.6],
    [1.06, 0, 0.345, 0.05, -0.62, 0, 0, -0.34, 0, 0, 0],
    [1.24, 0, 0.41, 0.02, -0.38, 0, 0, -0.28, 0, 0, 0],
    [1.5, 0, 0.47, 0, -0.16, 0, 0, -0.2, 0, 0, 0],
  ],
};

const FALLS: Record<DigFall['way'], Fall> = { side: SIDE, back: BACK, front: FRONT };

/**
 * Out of a ball taken with the hands the trunk stays upright under it: a knee on the floor to a short one, up off it as the ball is
 * well on its way; a side lunge to a wide one, the trunk over the near leg and up off it again. (By eye off the same film as `CHARACTER.fingers`)
 */
const KNEE: Fall = {
  on: [0, 0.3],
  off: [
    [0.72, 1.2],
    [0.72, 1.2],
  ],
  save: [
    [0, 0, 0.29, 0.07, 0, 0, 0, -0.1, 0, 0, 0],
    [0.14, 0, 0.266, 0.09, -0.06, 0, 0, -0.1, 0, 0, 0],
    [0.24, 0, 0.262, 0.1, -0.1, 0, 0, -0.1, 0, 0, 0],
    [0.42, 0, 0.262, 0.11, -0.12, 0, 0, -0.12, 0, 0, 0],
    [0.6, 0, 0.268, 0.11, -0.18, 0, 0, -0.14, 0, 0, 0],
    [0.8, 0, 0.34, 0.09, -0.24, 0, 0, -0.18, 0, 0, 0],
    [1.0, 0, 0.44, 0.04, -0.16, 0, 0, -0.16, 0, 0, 0],
    [1.24, 0, 0.49, 0, -0.08, 0, 0, -0.12, 0, 0, 0],
    [1.5, 0, 0.5, 0, -0.06, 0, 0, -0.1, 0, 0, 0],
  ],
  floor: [],
};
const LUNGE: Fall = {
  on: [0, 0.2],
  off: [
    [0.42, 0.9],
    [0.42, 0.9],
  ],
  save: [
    [0, -0.05, 0.38, 0.03, 0.02, -0.14, 0, -0.08, 0.04, 0, 0],
    [0.14, -0.05, 0.37, 0.02, -0.04, -0.14, 0, -0.1, 0.04, 0, 0],
    [0.3, -0.05, 0.38, 0.02, -0.08, -0.13, 0, -0.12, 0.05, 0, 0],
    [0.56, -0.09, 0.43, 0.01, -0.08, -0.05, 0, -0.12, 0.02, 0, 0],
    [0.8, -0.12, 0.47, 0, -0.08, 0, 0, -0.1, 0, 0, 0],
    [1.2, -0.12, 0.5, 0, -0.06, 0, 0, -0.1, 0, 0, 0],
  ],
  floor: [],
};
const HANDS_FALLS: Record<DigFall['way'], Fall> = { side: LUNGE, back: BACK_TALL, front: KNEE };
const fallOf = (f: DigFall): Fall => (f.hands ? HANDS_FALLS : FALLS)[f.way];

export const newFallPose = (): FallPose => ({
  lat: 0,
  y: 0,
  fwd: 0,
  pitch: 0,
  roll: 0,
  yaw: 0,
  spine: 0,
  bend: 0,
  near: 0,
  far: 0,
  side: 0,
});

/** 1: a fall of `amount` is to the floor, 0: saved. Not in between: a body half way down with nothing under it is held up by nothing */
export const toFloor = (amount: number): 0 | 1 => (amount >= PLAYER.digFall.down ? 1 : 0);

/** the body `t` s after the touch on its way out of a dig, into `out`; returns how much of the body it has (0..1) */
export function fallPose(f: DigFall, t: number, out: FallPose): number {
  const F = fallOf(f);
  const k = toFloor(f.amount);
  const rows = k ? F.floor : F.save;
  const at = (col: number) => curve(rows, t, col);
  const s = f.way === 'side' ? f.side : 1;
  out.side = f.way === 'side' ? s : 0;
  out.lat = s * at(1);
  out.y = at(2);
  out.fwd = at(3);
  out.pitch = at(4);
  out.roll = s * at(5);
  out.yaw = s * at(6);
  out.spine = at(7);
  out.bend = s * at(8);
  out.near = smooth01(at(9));
  out.far = smooth01(at(10));
  const [from, to] = F.off[k];
  // (one there is hardly any of is hardly seen)
  const much = clamp01(f.amount / D.least);
  return much * smooth01((t - F.on[0]) / (F.on[1] - F.on[0])) * (1 - smooth01((t - from) / (to - from)));
}

/** how long after the touch a fall of `amount` has the body (s) */
export function fallTime(f: DigFall): number {
  return fallOf(f).off[toFloor(f.amount)][1];
}

/**
 * The feet under a fall, into `feet` (left and right, in m, which have the dig's own), for the body `p` it has `w` of now
 * and the dig's own hips (`down` from standing, `lat` to the right, m) the rest; `gone`: how far the body has come since the touch (m).
 * Returns how long a step of theirs takes (s)
 */
export function fallFeet(
  f: DigFall,
  t: number,
  d: RigDims,
  p: FallPose,
  w: number,
  hips: { drop: number; lat: number },
  feet: readonly [PassFoot, PassFoot],
  gone: V,
): number {
  const F = D.feet;
  const H = d.H;
  const k = toFloor(f.amount);
  // (a dig he is up from at once has next to none of this)
  const much = clamp01(f.amount / D.least);
  const up = lerp(F.up[0], F.up[1], k);
  const ahead = feet[0].fwd > feet[1].fwd ? 0 : 1;
  if (f.way === 'side') {
    // the near foot stays; the far one is left behind, pulled along on the side of its toes, and comes in for him to stand up on
    const near = feet[f.side > 0 ? 1 : 0];
    const far = feet[f.side > 0 ? 0 : 1];
    near.lat = f.side * Math.max(f.side * near.lat, F.under * H);
    near.toes = F.toes;
    const hip = lerp(hips.lat, near.lat + p.lat * H, w);
    if (t < up) {
      const high = lerp(d.hipJointY - hips.drop, p.y * H + d.hipJointY - d.hipY, w) - d.ankleY;
      const leg = (d.thigh + d.shin) * F.straight;
      const out = f.side * hip - d.hipJointX - Math.sqrt(Math.max(0, leg * leg - high * high));
      if (f.side * far.lat < out) {
        far.lat = f.side * out;
        far.drag = true;
      }
      far.heel = F.heel * smoothstep(0.1, 0.3, t);
    } else {
      far.lat = near.lat - f.side * F.stand * H;
      far.heel = 0;
    }
  } else if (f.way === 'back') {
    // a step back with the back foot, far enough to come to rest on: the body is still going there (`PLAYER.digFall.goOn`),
    // and the foot goes to where it will be. Then the front one after it. One who sits down has no time for either
    const back = feet[1 - ahead];
    const front = feet[ahead];
    const G = PLAYER.digFall.goOn;
    const moved = -gone.z;
    // (each lands under its own hip: he does not come to rest with the feet still out where he reached for the ball)
    const under = (foot: PassFoot) => {
      foot.lat = G.away * (f.off ?? 0) * f.amount - gone.x + (foot === feet[0] ? -1 : 1) * D.base.foot * H;
      foot.toes = D.base.toes;
    };
    if (k) {
      if (t > up) [back.fwd, front.fwd] = [-0.03 * H, 0];
    } else {
      const to = -G.back * f.amount;
      // (out of a ball taken with the hands: `BACK_TALL`)
      if (t > F.first) {
        back.fwd = moved + lerp(back.fwd - moved, to - F.back * (f.hands ? F.hands : 1) * H, much);
        // (his weight comes down on it: flat)
        back.heel = 0;
        under(back);
      }
      if (t > F.second) {
        front.fwd = moved + to + F.stagger * H;
        under(front);
      }
      if (t > up) back.fwd = moved + to - F.stagger * H;
    }
  } else {
    // down over the toes: the shins go back along the floor, one leg or both
    for (let i = 0; i < 2; i++) {
      const foot = feet[i];
      const down = i === ahead ? k : much;
      // (up again off one and then the other: a step each)
      if (t > up + (i === ahead ? 0 : F.step)) {
        foot.fwd = i === ahead ? 0.02 * H : -0.03 * H;
        continue;
      }
      const back = down * smoothstep(0.1, 0.3, t);
      foot.fwd = lerp(foot.fwd + (i === ahead ? much - k : 0) * F.front * H * smoothstep(0.02, 0.1, t), (p.fwd - F.shin) * H, back);
      foot.heel = F.toe * back;
      foot.lat *= 1 - 0.35 * back;
      foot.drag = back > 0;
    }
  }
  return F.step;
}

/** which way the knee of the leg at `s` (1 the right) bends in a fall, into `out` (the body's frame) */
export function fallKnee(f: DigFall, s: number, out: V): V {
  if (f.way === 'back') return toFloor(f.amount) ? out.set(s * 0.35, 1, 0.3) : out.set(s * 0.2, 0.05, 1);
  if (f.way === 'front') return out.set(s * 0.15, -0.15, 1);
  return s === f.side ? out.set(s * 0.65, 0.3, 1) : out.set(s * 0.1, 0.5, 0.8);
}
