import * as THREE from 'three';
import { CHARACTER } from '../config';
import type { RigDims } from '../game/proportions';

/**
 * The room an arm has beside its own body (`CHARACTER.room`): the legs and the trunk as rounded rods, and how far an arm
 * that would go through one has to move to lie against it. Pure: only what is drawn (docs/adr/0008).
 */

type V = THREE.Vector3;

/** a limb: a rod from `a` to `b`, `ra` thick (its radius, m) at the one end and `rb` at the other */
export interface Rod {
  a: V;
  b: V;
  ra: number;
  rb: number;
}

export const newRod = (): Rod => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), ra: 0, rb: 0 });

const _ab = new THREE.Vector3();
const _p = new THREE.Vector3();
const _way = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _q = new THREE.Vector3();
const _bend = new THREE.Vector3();

/**
 * How far something `r` thick at `p` has to go to be clear of `rod` (m; 0: it is), towards `prefer` as nearly as square to
 * the rod allows: into `out`, a unit vector. Always the same way out, so an arm deep in a leg is never sent out behind it
 */
export function wayOut(p: V, r: number, rod: Rod, prefer: V, out: V): number {
  _ab.subVectors(rod.b, rod.a);
  const l2 = _ab.lengthSq();
  const u = _p.subVectors(p, rod.a).dot(_ab) / l2;
  const end = Math.min(1, Math.max(0, u));
  const R = r + rod.ra + (rod.rb - rod.ra) * end;
  // (from the rod's axis, or past either end from that end)
  _p.addScaledVector(_ab, -end);
  if (_p.lengthSq() >= R * R) return 0;
  out.copy(prefer).addScaledVector(_ab, -prefer.dot(_ab) / l2);
  if (out.lengthSq() < 1e-6) return 0;
  out.normalize();
  const along = _p.dot(out);
  return Math.sqrt(along * along + R * R - _p.lengthSq()) - along;
}

/** where the elbow is of an arm from `shoulder` to `wrist` that bends towards `pole` (`upper` and `fore` m long) */
export function elbowOf(shoulder: V, wrist: V, pole: V, upper: number, fore: number, out: V): V {
  out.subVectors(wrist, shoulder);
  const l = Math.min(Math.max(out.length(), Math.abs(upper - fore) + 1e-3), upper + fore);
  out.normalize();
  const along = (upper * upper - fore * fore + l * l) / (2 * l);
  _bend.copy(pole).addScaledVector(out, -pole.dot(out)).normalize();
  return out
    .multiplyScalar(along)
    .add(shoulder)
    .addScaledVector(_bend, Math.sqrt(Math.max(0, upper * upper - along * along)));
}

/**
 * How far a wrist at `wrist` has to move for its forearm and hand to be clear of `rods`, into `out`. `ways`: which way it goes
 * for each. The hand runs on along the forearm (`d.hand` long)
 */
export function armRoom(shoulder: V, wrist: V, pole: V, d: RigDims, rods: readonly Rod[], ways: readonly V[], out: V): V {
  const K = CHARACTER.room;
  out.set(0, 0, 0);
  for (let pass = 0; pass < K.tries; pass++) {
    let most = 0;
    _q.copy(wrist).add(out);
    elbowOf(shoulder, _q, pole, d.upperArm, d.foreArm, _elbow);
    const [ex, ey, ez] = [_elbow.x, _elbow.y, _elbow.z];
    const [wx, wy, wz] = [_q.x, _q.y, _q.z];
    let [mx, my, mz] = [0, 0, 0];
    for (const [u, r] of K.arm) {
      _q.set(ex + (wx - ex) * u, ey + (wy - ey) * u, ez + (wz - ez) * u);
      for (let i = 0; i < rods.length; i++) {
        // (the wrist goes further than a point halfway down the forearm does)
        const k = wayOut(_q, r * d.H, rods[i], ways[i], _way) / Math.min(1, Math.max(u, K.arm[0][0]));
        if (k > most) {
          most = k;
          [mx, my, mz] = [_way.x * k, _way.y * k, _way.z * k];
        }
      }
    }
    if (most < 1e-3) break;
    out.x += mx;
    out.y += my;
    out.z += mz;
  }
  return out;
}
