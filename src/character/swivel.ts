import * as THREE from 'three';
import { CHARACTER } from '../config';
import { clamp, wrapAngle } from '../core/mathx';

/**
 * The swivel of an arm. With the shoulder and the hand where they are, the elbow can still go round the line between them, and
 * where it goes decides how far the forearm has to turn and the wrist to bend for the hand to face the way it does. A person's goes
 * where both are within what those joints do (`CHARACTER.armRange`); an animator that picks the elbow's way on its own asks for a
 * forearm turned 170 degrees now and then. Pure.
 */

type V = THREE.Vector3;

/** how a hand sits on its forearm (rad): the forearm turned (+ palm down, pronated), the wrist bent back (+) and to the little finger's side (+) */
export interface ArmTwist {
  turn: number;
  back: number;
  side: number;
}

const _dir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _u = new THREE.Vector3();
const _f = new THREE.Vector3();
const _lz = new THREE.Vector3();
const _hx = new THREE.Vector3();
const _hy = new THREE.Vector3();
const _hz = new THREE.Vector3();

/**
 * The joints of an arm, side `s` (-1 left, 1 right), its upper arm going `u` and its forearm `f` (unit), the elbow pointing `pole`, the fingers running
 * `fore` and the palm facing `palm`.
 */
export function armTwist(s: number, u: V, f: V, pole: V, fore: V, palm: V, out: ArmTwist): ArmTwist {
  // the forearm's own frame, as `armIK` has it: x its hinge, y back up it; and the hand's, as `orientBone` has it
  _hinge.crossVectors(pole, u).normalize();
  _lz.crossVectors(f, _hinge);
  _hy.copy(fore).negate();
  _hx
    .copy(palm)
    .multiplyScalar(-s)
    .addScaledVector(_hy, s * palm.dot(_hy))
    .normalize();
  _hz.crossVectors(_hx, _hy);
  // the hand's axes in the forearm's frame (y is -f)
  const xx = _hx.dot(_hinge);
  const zz = _hz.dot(_lz);
  const yy = -_hy.dot(f);
  const turn = 2 * Math.atan2(_hz.dot(_hinge) - _hx.dot(_lz), 1 + xx + yy + zz);
  // the way the fingers run, seen from a forearm that has turned with the palm
  const [x, z] = [-_hy.dot(_hinge), -_hy.dot(_lz)];
  const [c, sn] = [Math.cos(turn), Math.sin(turn)];
  const [bx, bz] = [x * c - z * sn, x * sn + z * c];
  const flat = Math.hypot(bx, bz);
  const swing = flat > 1e-6 ? Math.acos(clamp(yy, -1, 1)) / flat : 0;
  out.turn = s * wrapAngle(turn);
  out.back = s * bx * swing;
  out.side = bz * swing;
  return out;
}

const _t: ArmTwist = { turn: 0, back: 0, side: 0 };
/** how far (rad) out of a joint's range `v` is */
const past = (v: number, [least, most]: readonly [number, number]) => Math.max(0, v - most, least - v);

/** what an arm pays for having its elbow `off` rad round from the way it was asked to point: out of range it pays by the square */
function costOf(off: number, last: number, t: ArmTwist): number {
  const R = CHARACTER.armRange;
  const turn = Math.abs(wrapAngle(t.turn - (R.turn[0] + R.turn[1]) / 2)) - (R.turn[1] - R.turn[0]) / 2;
  return R.style * off * off + R.steady * (off - last) ** 2 + Math.max(0, turn) ** 2 + past(t.side, R.side) ** 2;
}

/**
 * How far round (rad) from `pole` the elbow of an arm from `shoulder` to `wrist` goes, `a` and `b` long, for the hand on side `s` to run
 * `fore` and face `palm`: `last` is how far it was round a frame ago.
 */
export function swivel(s: number, shoulder: V, wrist: V, a: number, b: number, pole: V, fore: V, palm: V, last: number): number {
  const R = CHARACTER.armRange;
  _dir.subVectors(wrist, shoulder);
  const d = clamp(_dir.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.9995);
  _dir.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - along * along));
  const at = (off: number) => {
    _pole.copy(pole).addScaledVector(_dir, -pole.dot(_dir)).normalize().applyAxisAngle(_dir, off);
    _u.copy(_dir).multiplyScalar(along).addScaledVector(_pole, h).divideScalar(a);
    _f.copy(_dir)
      .multiplyScalar(d - along)
      .addScaledVector(_pole, -h)
      .divideScalar(b);
    return costOf(off, last, armTwist(s, _u, _f, _pole, fore, palm, _t));
  };
  // (most arms are well within it where they are)
  if (Math.abs(last) < 1e-3 && at(0) < 1e-6) return 0;
  let best = 0;
  let least = Infinity;
  for (let k = -R.looks; k <= R.looks; k++) {
    const off = (k / R.looks) * R.most;
    const c = at(off);
    if (c < least) [best, least] = [off, c];
  }
  // (between two looks: where the curve through the best one and its neighbours is lowest)
  const step = R.most / R.looks;
  const [l, r] = [at(best - step), at(best + step)];
  const bow = l + r - 2 * least;
  return bow > 1e-9 ? clamp(best + (0.5 * step * (l - r)) / bow, -R.most, R.most) : best;
}

/** an arm's twist brought within what its joints do (`CHARACTER.armRange`), the shorter way round to it */
export function inRange(t: ArmTwist): ArmTwist {
  const R = CHARACTER.armRange;
  const middle = (R.turn[0] + R.turn[1]) / 2;
  t.turn = clamp(middle + wrapAngle(t.turn - middle), R.turn[0], R.turn[1]);
  t.back = clamp(t.back, R.back[0], R.back[1]);
  t.side = clamp(t.side, R.side[0], R.side[1]);
  return t;
}

const _axis = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _arm = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _y = new THREE.Vector3(0, 1, 0);

/** the way the fingers run and the palm faces, into `fore` and `palm`, of a hand that sits `t` on its forearm: `armTwist` the other way round */
export function handOn(s: number, u: V, f: V, pole: V, t: ArmTwist, fore: V, palm: V): void {
  _hinge.crossVectors(pole, u).normalize();
  _lz.crossVectors(f, _hinge);
  _arm.setFromRotationMatrix(_m.makeBasis(_hinge, _hy.copy(f).negate(), _lz));
  _arm.multiply(_q.setFromAxisAngle(_y, s * t.turn));
  // (the swing from straight on to `back` and `side`: about the axis square to both)
  const swing = Math.hypot(t.back, t.side);
  if (swing > 1e-6) _arm.multiply(_q.setFromAxisAngle(_axis.set(-t.side / swing, 0, (s * t.back) / swing), swing));
  fore.set(0, -1, 0).applyQuaternion(_arm);
  palm.set(-s, 0, 0).applyQuaternion(_arm);
}
