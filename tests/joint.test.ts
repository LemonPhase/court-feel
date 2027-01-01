import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Joint, poseFrom } from '../src/character/joint';
import { Rng } from '../src/core/mathx';

// The body's bones only skip work: whatever is done to them, in whatever order, they are where three's own are, to the last bit.

/** a root, a mesh and a small body of six bones: hips, chest, arm, hand, and a finger of two joints */
function body(bone: (loose: boolean) => THREE.Bone) {
  const root = new THREE.Group();
  const mesh = new THREE.Group();
  root.add(mesh);
  const bones: THREE.Bone[] = [];
  for (let i = 0; i < 6; i++) {
    const b = bone(i === 4);
    b.position.set(0.1 * i, 0.3, -0.05 * i);
    (bones[i - 1] ?? mesh).add(b);
    bones.push(b);
  }
  return { root, bones };
}

describe('a bone that works its place out only when it has moved', () => {
  it("is always where three's own bone is: turned, set by its angles, moved, scaled, asked for one at a time or all at once", () => {
    const rng = new Rng(5);
    const mine = body((loose) => new Joint(loose));
    const three = body(() => new THREE.Bone());
    const at = [new THREE.Vector3(), new THREE.Vector3()];
    const q = [new THREE.Quaternion(), new THREE.Quaternion()];
    for (let n = 0; n < 20_000; n++) {
      const i = Math.floor(rng.next() * 6);
      const [a, b, c] = [rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5];
      const what = Math.floor(rng.next() * 10);
      for (const [k, { root, bones }] of [mine, three].entries()) {
        const bone = bones[i];
        if (what === 0) bone.rotation.set(a, b, c);
        else if (what === 1) bone.quaternion.set(a, b, c, 1).normalize();
        else if (what === 2) bone.quaternion.identity();
        else if (what === 3) bone.quaternion.slerp(q[k].set(b, a, c, 1).normalize(), 0.3);
        else if (what === 4) bone.position.y += a * 0.01;
        else if (what === 5) bone.scale.setScalar(1 + a * 0.1);
        else if (what === 6) root.position.set(a, b, c);
        else if (what === 7) root.updateMatrixWorld(true);
        else if (what === 8) bone.updateMatrixWorld(true);
        else {
          bone.position.x += b * 0.01;
          bone.updateMatrix();
        }
        bone.getWorldPosition(at[k]);
        bone.getWorldQuaternion(q[k]);
      }
      expect(at[0].toArray()).toEqual(at[1].toArray());
      expect(q[0].toArray()).toEqual(q[1].toArray());
      if (n % 50 === 0) {
        for (const { root } of [mine, three]) root.updateMatrixWorld(true);
        for (let j = 0; j < 6; j++) expect(mine.bones[j].matrixWorld.elements).toEqual(three.bones[j].matrixWorld.elements);
      }
    }
  });

  it('a pose leaves the fingers for later: asked for, or drawn, they are with the hand', () => {
    const { root, bones } = body((loose) => new Joint(loose));
    root.updateMatrixWorld(true);
    const was = bones[4].matrixWorld.clone();
    bones[2].rotation.set(0.4, 0, 0);
    poseFrom(bones[2]);
    expect(bones[4].matrixWorld.equals(was)).toBe(true);
    const asked = bones[5].getWorldPosition(new THREE.Vector3());
    root.updateMatrixWorld(true);
    expect(asked.toArray()).toEqual(new THREE.Vector3().setFromMatrixPosition(bones[5].matrixWorld).toArray());
    expect(bones[4].matrixWorld.equals(was)).toBe(false);
  });
});
