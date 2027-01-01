// A hand as the body draws it, in capsules: the palm (one from the wrist to each finger's knuckle),
// each finger's three segments and the thumb's three, each as thick as the model makes it. Enough to
// tell whether one hand goes into the other, or a thumb into its own fingers.
import * as THREE from 'three';
import type { AthleteView } from '../src/character/athleteView';
import { FINGER_END, FINGERS, THUMB_END, THUMB_RADII, thumbPath } from '../src/character/hand';

export interface Capsule {
  name: string;
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: number;
}

/** the capsules of one hand, where the view last posed it */
export function handCapsules(v: AthleteView, L: 'L' | 'R'): Capsule[] {
  const B = v.rig.bones;
  const H = v.athlete.height;
  const s = L === 'L' ? -1 : 1;
  v.root.updateMatrixWorld(true);
  const out: Capsule[] = [];
  const hand = B[`hand${L}`];
  for (const f of FINGERS) {
    const base = B[`${f.name}${L}`];
    const mid = B[`${f.name}Tip${L}`];
    const knuckle = base.getWorldPosition(new THREE.Vector3());
    const joint = mid.getWorldPosition(new THREE.Vector3());
    // the palm starts a centimetre past the wrist crease, and is not quite as thick as it is at the knuckles
    out.push({
      name: `palm-${f.name}`,
      a: hand.localToWorld(new THREE.Vector3(0, -0.01 * H, f.z * H)),
      b: knuckle,
      r: v.rig.dims.palmThick * 0.9,
    });
    out.push({ name: `${f.name}1`, a: knuckle, b: joint, r: f.r * H });
    const end = B[`${f.name}End${L}`];
    const last = end.getWorldPosition(new THREE.Vector3());
    const tip = end.localToWorld(new THREE.Vector3(0, -f.len * (1 - FINGER_END) * H, 0));
    out.push({ name: `${f.name}2`, a: joint, b: last, r: f.r * H * 0.9 });
    out.push({ name: `${f.name}3`, a: last, b: tip, r: f.r * H * 0.85 });
  }
  const path = thumbPath(s);
  const j = path[THUMB_END].p;
  const e = path[path.length - 1].p;
  const t0 = B[`thumb${L}`].getWorldPosition(new THREE.Vector3());
  const t1 = B[`thumbTip${L}`].getWorldPosition(new THREE.Vector3());
  const t2 = B[`thumbEnd${L}`].getWorldPosition(new THREE.Vector3());
  const t3 = B[`thumbEnd${L}`].localToWorld(new THREE.Vector3((e[0] - j[0]) * H, (e[1] - j[1]) * H, (e[2] - j[2]) * H));
  out.push({ name: 'thumb1', a: t0, b: t1, r: THUMB_RADII[1] * H });
  out.push({ name: 'thumb2', a: t1, b: t2, r: THUMB_RADII[5] * H });
  out.push({ name: 'thumb3', a: t2, b: t3, r: THUMB_RADII[7] * H });
  return out;
}

const _p = new THREE.Vector3();
const _c = new THREE.Vector3();

/** the shortest distance between two segments' centre lines (m), sampled finely enough for centimetre segments */
export function axisDistance(x: Capsule, y: Capsule): number {
  const l1 = new THREE.Line3(x.a, x.b);
  const l2 = new THREE.Line3(y.a, y.b);
  let best = Infinity;
  for (let i = 0; i <= 16; i++) {
    l1.at(i / 16, _p);
    best = Math.min(best, l2.closestPointToPoint(_p, true, _c).distanceTo(_p));
    l2.at(i / 16, _p);
    best = Math.min(best, l1.closestPointToPoint(_p, true, _c).distanceTo(_p));
  }
  return best;
}

/** how far (m) two capsules go into each other; negative is the gap between them */
export function depth(x: Capsule, y: Capsule): number {
  return x.r + y.r - axisDistance(x, y);
}
